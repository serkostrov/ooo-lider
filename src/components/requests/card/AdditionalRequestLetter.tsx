import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import {
  useBlankTemplates,
  type BlankTemplate,
} from "@/components/directories/blank-templates/data";
import { useRequestTypes } from "@/components/directories/request-types/data";
import { Field } from "@/components/directories/common";
import type { FieldValue, RequestRow } from "@/components/requests/data";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { showError } from "@/lib/format";
import {
  prepareAdditionalLetter,
  sendRequestDocEmail,
} from "@/lib/request-docs/sendRequestDocEmail";
import { isValidEmail } from "@/lib/validation";

export function AdditionalRequestLetter({ r, values }: { r: RequestRow; values: FieldValue[] }) {
  const { data: types } = useRequestTypes();
  const { data: templates = [] } = useBlankTemplates();
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const type = types?.find((item) => item.id === r.request_type_id);
  const available = templates.filter(
    (template) =>
      template.engine &&
      template.is_active &&
      !template.is_draft &&
      template.id !== type?.blank_template_id &&
      type?.additional_blank_template_ids?.includes(template.id),
  );
  const template = available.find((item) => item.id === selectedId);
  const send = useMutation({
    mutationFn: async (draft: { to: string; subject: string; text: string }) => {
      if (!template) throw new Error("Выберите шаблон письма");
      const result = await sendRequestDocEmail({
        r,
        values,
        ...draft,
        additionalTemplate: template,
      });
      if (!result.ok) throw new Error(result.error);
      return result.to;
    },
    onSuccess: (to) => {
      toast.success(`Дополнительное письмо отправлено на ${to}`);
      setOpen(false);
      setSelectedId("");
    },
    onError: showError,
  });

  if (available.length === 0) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (send.isPending) return;
        setOpen(next);
        if (!next) setSelectedId("");
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full gap-1.5 px-3 text-sm sm:h-9 sm:w-auto sm:shrink-0"
        >
          <Mail className="size-4 shrink-0" />
          Отправить дополнительное письмо
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Дополнительное письмо</DialogTitle>
          <DialogDescription>
            Выберите шаблон и укажите получателя письма по заявке №{r.number}.
          </DialogDescription>
        </DialogHeader>
        <Field label="Шаблон письма">
          <Select value={selectedId} onValueChange={setSelectedId} disabled={send.isPending}>
            <SelectTrigger aria-label="Шаблон письма">
              <SelectValue placeholder="Выберите шаблон" />
            </SelectTrigger>
            <SelectContent>
              {available.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {template && (
          <LetterDraft
            key={template.id}
            r={r}
            values={values}
            template={template}
            pending={send.isPending}
            onSend={send.mutate}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function LetterDraft({
  r,
  values,
  template,
  pending,
  onSend,
}: {
  r: RequestRow;
  values: FieldValue[];
  template: BlankTemplate;
  pending: boolean;
  onSend: (draft: { to: string; subject: string; text: string }) => void;
}) {
  const defaults = useQuery({
    queryKey: [
      "additional-letter",
      r.id,
      template.id,
      template.name,
      template.config.messageTemplate,
      values,
    ],
    queryFn: () => prepareAdditionalLetter(r, values, template),
  });
  const [to, setTo] = useState("");
  const [subjectEdit, setSubject] = useState<string>();
  const [textEdit, setText] = useState<string>();
  const subject = subjectEdit ?? defaults.data?.subject ?? "";
  const text = textEdit ?? defaults.data?.text ?? "";
  const canSend =
    !pending && !!defaults.data && isValidEmail(to.trim()) && !!subject.trim() && !!text.trim();

  if (defaults.isPending)
    return <p className="text-sm text-muted-foreground">Подготовка письма…</p>;
  if (defaults.isError) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-destructive">Не удалось заполнить шаблон</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void defaults.refetch()}>
          Повторить
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend({ to: to.trim(), subject, text });
      }}
    >
      <Field label="Получатель" required>
        <Input
          aria-label="Получатель"
          type="email"
          required
          value={to}
          onChange={(e) => setTo(e.target.value)}
          disabled={pending}
        />
      </Field>
      <Field label="Тема" required>
        <Input
          aria-label="Тема"
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          disabled={pending}
        />
      </Field>
      <Field label="Текст письма" required>
        <Textarea
          aria-label="Текст письма"
          required
          className="max-h-60"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={pending}
        />
      </Field>
      {template.format !== "message" && (
        <p className="text-sm text-muted-foreground">
          Вложение будет сформировано по шаблону «{template.name}».
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={!canSend}>
          {pending ? "Отправляем…" : "Отправить письмо"}
        </Button>
      </DialogFooter>
    </form>
  );
}
