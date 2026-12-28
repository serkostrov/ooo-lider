import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCustomersShort, useObject, useObjects } from "@/components/objects/data";
import { showError } from "@/lib/format";
import { mskToday } from "@/lib/dates";
import { openFile } from "@/lib/files";
import { fieldLabelClass, fieldStackClass } from "@/lib/ui";
import { RegistryAttachments } from "./RegistryAttachments";
import { RegistryFieldInput } from "./RegistryFieldInputs";
import {
  systemValue,
  useRegistryJournalFields,
  useRegistrySave,
  type RegistryEntry,
  type RegistryJournalField,
} from "./data";

const NONE = "__none__";
const ORPHAN = "__orphan__";
const NO_OBJECT = "__no_object__";

function counterpartyMatchKey(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[«»„“”"']/g, "")
    .replace(/\s+/g, " ");
}

function isCompactField(f: RegistryJournalField) {
  return (
    f.field_type === "date" ||
    f.field_type === "number" ||
    f.system_key === "in_letter_no"
  );
}

type FieldGroup =
  | { kind: "row"; fields: RegistryJournalField[] }
  | { kind: "block"; field: RegistryJournalField };

function groupRegistryFields(fields: RegistryJournalField[]): FieldGroup[] {
  const out: FieldGroup[] = [];
  let i = 0;
  while (i < fields.length) {
    const f = fields[i]!;
    if (isCompactField(f)) {
      const row: RegistryJournalField[] = [f];
      if (fields[i + 1] && isCompactField(fields[i + 1]!)) {
        row.push(fields[i + 1]!);
        i += 2;
      } else {
        i += 1;
      }
      out.push({ kind: "row", fields: row });
    } else {
      out.push({ kind: "block", field: f });
      i += 1;
    }
  }
  return out;
}

function FieldBlock({
  field,
  value,
  onChange,
  counterpartySelect,
}: {
  field: RegistryJournalField;
  value: string;
  onChange: (v: string) => void;
  counterpartySelect: {
    selectedCustomerId: string;
    counterparty: string;
    customers: { id: string; name: string }[];
    onPick: (id: string) => void;
  } | null;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">
        {field.label}
        {field.is_required ? " *" : ""}
      </span>
      {counterpartySelect ? (
        <Select value={counterpartySelect.selectedCustomerId} onValueChange={counterpartySelect.onPick}>
          <SelectTrigger className="h-9 w-full text-sm">
            <SelectValue placeholder="Выберите из справочника" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE} className="text-sm text-muted-foreground">
              Не указан
            </SelectItem>
            {counterpartySelect.selectedCustomerId === ORPHAN &&
            counterpartySelect.counterparty.trim() ? (
              <SelectItem value={ORPHAN} className="text-sm">
                {counterpartySelect.counterparty.trim()} (не из справочника)
              </SelectItem>
            ) : null}
            {counterpartySelect.customers.map((c) => (
              <SelectItem key={c.id} value={c.id} className="text-sm">
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <RegistryFieldInput field={field} value={value} onChange={onChange} />
      )}
    </label>
  );
}

export function RegistryEntryForm({
  journalId,
  entry,
  onSaved,
  onCancel,
  defaultObjectId = null,
}: {
  journalId: string;
  entry: RegistryEntry | null;
  onSaved: (id: string) => void;
  onCancel: () => void;
  /** При создании с вкладки объекта — сразу привязать к нему. */
  defaultObjectId?: string | null;
}) {
  const save = useRegistrySave();
  const { data: fields = [], isLoading: fieldsLoading } = useRegistryJournalFields(journalId);
  const { data: customers = [] } = useCustomersShort();
  const { data: objects = [] } = useObjects();
  const seedObjectId = !entry ? defaultObjectId : null;
  const { data: seedObject } = useObject(seedObjectId ?? "", { enabled: !!seedObjectId });
  const [values, setValues] = useState<Record<string, string>>({});
  const [objectId, setObjectId] = useState<string | null>(
    () => entry?.object_id ?? defaultObjectId ?? null,
  );
  const fieldsKey = useMemo(() => fields.map((f) => f.id).join(","), [fields]);
  const entryKey = entry?.id ?? "new";
  const objectLocked = !!defaultObjectId && !entry;

  useEffect(() => {
    if (!fieldsKey) return;
    const next: Record<string, string> = {};
    for (const f of fields) {
      if (entry) next[f.id] = systemValue(entry, f);
      else if (f.system_key === "out_date") next[f.id] = mskToday();
      else if (f.system_key === "counterparty" && seedObject?.customer_name) {
        next[f.id] = seedObject.customer_name;
      } else next[f.id] = "";
    }
    setValues(next);
    setObjectId(entry?.object_id ?? defaultObjectId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when entry/fields/seed object ready
  }, [entryKey, fieldsKey, defaultObjectId, seedObject?.customer_name]);

  const setField = (f: RegistryJournalField, v: string) => {
    setValues((prev) => ({ ...prev, [f.id]: v }));
  };

  const counterpartyField = fields.find((f) => f.system_key === "counterparty");
  const counterparty = counterpartyField ? values[counterpartyField.id] ?? "" : "";

  const selectedCustomerId = useMemo(() => {
    const name = counterparty.trim();
    if (!name) return NONE;
    const exact = customers.find((c) => c.name === name);
    if (exact) return exact.id;
    const key = counterpartyMatchKey(name);
    return customers.find((c) => counterpartyMatchKey(c.name) === key)?.id ?? ORPHAN;
  }, [counterparty, customers]);

  if (fieldsLoading) {
    return <p className="text-sm text-muted-foreground">Загрузка полей…</p>;
  }

  return (
    <div className="space-y-4">
      {entry ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {entry.request_number != null ? (
              <span title="Номер заявки в системе">заявка №{entry.request_number}</span>
            ) : (
              <span>вручную</span>
            )}
            {entry.object_name ? <span className="line-clamp-1">{entry.object_name}</span> : null}
          </div>
          {entry.out_doc_path ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => void openFile(entry.out_doc_path!).catch(showError)}
            >
              <FileText className="size-3.5" />
              Отправленный бланк
            </Button>
          ) : null}
          {entry.request_id ? (
            <Link
              to="/requests/$requestId"
              params={{ requestId: entry.request_id }}
              className="text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              Карточка заявки
              {entry.request_number != null ? ` №${entry.request_number}` : ""}
            </Link>
          ) : null}
        </div>
      ) : null}

      <form
        className="max-w-3xl space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const byKey = (key: string) =>
            fields.find((f) => f.system_key === key)
              ? values[fields.find((f) => f.system_key === key)!.id] ?? ""
              : "";

          const outContent = byKey("out_content");
          const inContent = byKey("in_content");
          if (!outContent.trim() && !inContent.trim()) {
            toast.error("Укажите исходящее или входящее содержание");
            return;
          }
          for (const f of fields) {
            if (f.is_required && !(values[f.id] ?? "").trim()) {
              toast.error(`Заполните «${f.label}»`);
              return;
            }
          }

          const extra: Record<string, unknown> = {};
          for (const f of fields) {
            if (!f.system_key) extra[f.id] = values[f.id] ?? "";
          }

          save.mutate(
            {
              id: entry?.id ?? null,
              journal_id: journalId,
              counterparty: byKey("counterparty"),
              out_date: byKey("out_date") || null,
              out_content: outContent,
              in_date: byKey("in_date") || null,
              in_letter_no: byKey("in_letter_no"),
              in_content: inContent,
              object_id: objectId,
              extra,
            },
            {
              onSuccess: (id) => {
                toast.success(entry ? "Сохранено" : "Добавлено");
                onSaved(id);
              },
              onError: showError,
            },
          );
        }}
      >
        <label className={fieldStackClass}>
          <span className={fieldLabelClass}>Объект</span>
          <Select
            value={objectId ?? NO_OBJECT}
            disabled={objectLocked}
            onValueChange={(v) => setObjectId(v === NO_OBJECT ? null : v)}
          >
            <SelectTrigger className="h-9 w-full text-sm">
              <SelectValue placeholder="Не привязан" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_OBJECT} className="text-sm">
                Не привязан
              </SelectItem>
              {objects.map((o) => (
                <SelectItem key={o.id} value={o.id} className="text-sm">
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {objectLocked ? (
            <span className="text-xs text-muted-foreground">Привязка с вкладки объекта</span>
          ) : (
            <span className="text-xs text-muted-foreground">
              Без объекта запись не попадёт во вкладку «Реестр» на карточке объекта
            </span>
          )}
        </label>

        {groupRegistryFields(fields).map((group, gi) =>
          group.kind === "row" ? (
            <div key={`row-${gi}`} className="grid gap-3 sm:grid-cols-2">
              {group.fields.map((f) => (
                <FieldBlock
                  key={f.id}
                  field={f}
                  value={values[f.id] ?? ""}
                  onChange={(v) => setField(f, v)}
                  counterpartySelect={
                    f.system_key === "counterparty"
                      ? {
                          selectedCustomerId,
                          counterparty,
                          customers,
                          onPick: (id) => {
                            if (id === NONE) {
                              setField(f, "");
                              return;
                            }
                            if (id === ORPHAN) return;
                            const c = customers.find((x) => x.id === id);
                            if (c) setField(f, c.name);
                          },
                        }
                      : null
                  }
                />
              ))}
            </div>
          ) : (
            <FieldBlock
              key={group.field.id}
              field={group.field}
              value={values[group.field.id] ?? ""}
              onChange={(v) => setField(group.field, v)}
              counterpartySelect={
                group.field.system_key === "counterparty"
                  ? {
                      selectedCustomerId,
                      counterparty,
                      customers,
                      onPick: (id) => {
                        if (id === NONE) {
                          setField(group.field, "");
                          return;
                        }
                        if (id === ORPHAN) return;
                        const c = customers.find((x) => x.id === id);
                        if (c) setField(group.field, c.name);
                      },
                    }
                  : null
              }
            />
          ),
        )}

        {entry ? (
          <RegistryAttachments entryId={entry.id} />
        ) : (
          <p className="text-xs text-muted-foreground">
            Прикрепить файлы можно после сохранения записи.
          </p>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <Button type="submit" disabled={save.isPending} className="h-9 min-w-28 text-sm">
            {save.isPending ? "Сохранение…" : "Сохранить"}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} className="h-9 min-w-28 text-sm">
            Отмена
          </Button>
        </div>
      </form>
    </div>
  );
}
