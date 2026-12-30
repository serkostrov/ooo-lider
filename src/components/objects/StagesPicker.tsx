import { useMemo, useState } from "react";
import { Flag, ListChecks, Search } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRoles, useStageTemplatesFull, useWorkTypes, type StageTemplate, type SubstageTemplate } from "@/components/directories/stages/data";
import type { ProfileShort } from "./data";
import { cn } from "@/lib/utils";

/** Активные этапы справочника. */
export function useAvailableTemplates() {
  const { data: all = [], isLoading } = useStageTemplatesFull();
  return { templates: all.filter((t) => t.is_active), isLoading };
}

function executorHint(
  template: StageTemplate,
  members: ProfileShort[] | undefined,
  roleName: (code: string | null) => string,
): string {
  if (!template.executor_role) return "Роль исполнителя не задана";
  const role = roleName(template.executor_role);
  if (!members) return role;
  const people = members.filter(
    (m) => m.role_codes.includes(template.executor_role!) || m.role_code === template.executor_role,
  );
  if (people.length === 0) return `Исполнитель не назначен · ${role}`;
  return `${people.map((p) => p.full_name).join(", ")} · ${role}`;
}

/** Выбор этапов галочками, сгруппированных по группам (ТЗ 7.3, шаг 3). */
export function StagesPicker({
  templates,
  selected,
  onChange,
  members,
  onObjectCounts,
  substages,
}: {
  templates: StageTemplate[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Участники объекта — для подсказки исполнителей по роли шаблона. */
  members?: ProfileShort[];
  /** Сколько раз шаблон уже стоит на объекте (повторы разрешены). */
  onObjectCounts?: Record<string, number>;
  substages?: {
    templates: SubstageTemplate[];
    excluded: string[];
    onToggle: (id: string, checked: boolean) => void;
  };
}) {
  const { data: workTypes = [] } = useWorkTypes();
  const { data: roles = [] } = useRoles();
  const [query, setQuery] = useState("");
  const roleName = (code: string | null) => (code ? roles.find((r) => r.code === code)?.name ?? code : "");
  const counts = onObjectCounts ?? {};

  const childrenByParent = useMemo(() => {
    const groups = new Map<string, SubstageTemplate[]>();
    for (const child of substages?.templates ?? []) {
      const siblings = groups.get(child.parent_template_id) ?? [];
      siblings.push(child);
      groups.set(child.parent_template_id, siblings);
    }
    return groups;
  }, [substages?.templates]);
  const excludedSubstages = new Set(substages?.excluded);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        String(t.number).includes(q) ||
        childrenByParent.get(t.id)?.some((child) => child.name.toLowerCase().includes(q)) ||
        (t.executor_role && roleName(t.executor_role).toLowerCase().includes(q)),
    );
  }, [templates, query, roles, childrenByParent]);

  const sel = new Set(selected);
  const groups = [
    ...workTypes.map((w) => ({ id: w.id, name: w.name, items: filtered.filter((t) => t.work_type_id === w.id) })),
    {
      id: "none",
      name: "Без группы",
      items: filtered.filter((t) => !t.work_type_id || !workTypes.some((w) => w.id === t.work_type_id)),
    },
  ].filter((g) => g.items.length > 0);

  const setMany = (ids: string[], on: boolean) => {
    const next = new Set(sel);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(templates.filter((t) => next.has(t.id)).map((t) => t.id));
  };

  const alreadyOnObject = Object.values(counts).reduce((n, c) => n + (c > 0 ? 1 : 0), 0);
  const allEmpty = templates.length === 0;
  const noSearchHits = !allEmpty && filtered.length === 0;

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5">
        <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
          {substages
            ? "Подэтапы отмечены вместе с этапом. Снимите отметку с тех, которые не нужны в этом объекте."
            : "Номера слева — из справочника. Тот же этап можно добавить ещё раз."}
          {alreadyOnObject > 0 ? (
            <>
              {" "}
              Уже на объекте:{" "}
              <span className="font-semibold text-foreground">{alreadyOnObject}</span> шаблонов — отмечены
              бейджем.
            </>
          ) : null}
        </p>
        <span
          className={cn(
            "shrink-0 rounded-md px-2 py-1 text-xs font-medium tabular-nums",
            selected.length > 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
          )}
        >
          {selected.length} / {templates.length}
        </span>
      </div>

      {!allEmpty && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по названию или номеру…"
              className="h-9 pl-8 text-sm"
              aria-label="Поиск этапов"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-9 text-sm"
            disabled={filtered.length === 0}
            onClick={() => setMany(filtered.map((t) => t.id), true)}
          >
            Отметить{query.trim() ? " найденные" : " все"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-9 text-sm"
            disabled={selected.length === 0}
            onClick={() => setMany(templates.map((t) => t.id), false)}
          >
            Снять все
          </Button>
        </div>
      )}

      {allEmpty ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-12 text-center">
          <p className="text-sm font-medium text-foreground">В справочнике нет активных этапов</p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            Добавьте этапы в справочнике или создайте работу вне регламента со страницы объекта.
          </p>
        </div>
      ) : noSearchHits ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">Ничего не найдено по запросу «{query.trim()}»</p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
          {groups.map((g) => {
            const ids = g.items.map((t) => t.id);
            const count = ids.filter((id) => sel.has(id)).length;
            const all = count === ids.length && ids.length > 0;
            const onObjInGroup = ids.filter((id) => (counts[id] ?? 0) > 0).length;
            return (
              <section key={g.id} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                <div className="flex flex-wrap items-center gap-2 border-b border-border/80 bg-muted/40 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold tracking-tight">{g.name}</h3>
                    <p className="text-[11px] text-muted-foreground">
                      отмечено {count} из {ids.length}
                      {onObjInGroup > 0 ? ` · уже на объекте ${onObjInGroup}` : null}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-8 shrink-0 text-xs"
                    onClick={() => setMany(ids, !all)}
                  >
                    {all ? "Снять группу" : "Отметить группу"}
                  </Button>
                </div>
                <ul className="divide-y divide-border/70">
                  {g.items.map((t) => {
                    const on = sel.has(t.id);
                    const onObj = counts[t.id] ?? 0;
                    const children = childrenByParent.get(t.id) ?? [];
                    return (
                      <li key={t.id}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-start gap-3 px-3.5 py-2.5 text-sm transition-colors",
                            on ? "bg-primary/[0.06]" : "hover:bg-muted/35",
                          )}
                        >
                          <Checkbox
                            className="mt-0.5 size-4"
                            checked={on}
                            onCheckedChange={(c) => setMany([t.id], c === true)}
                          />
                          <span className="mt-0.5 w-9 shrink-0 text-right font-semibold tabular-nums text-muted-foreground">
                            {t.number}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-medium leading-snug text-foreground">{t.name}</span>
                              {onObj > 0 && (
                                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                                  на объекте ×{onObj}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                              {executorHint(t, members, roleName)}
                              {onObj > 0 ? " · можно добавить ещё раз" : null}
                            </span>
                          </span>
                          {t.is_critical && (
                            <Flag
                              className="mt-0.5 size-3.5 shrink-0 fill-destructive text-destructive"
                              aria-label="Критичный"
                            />
                          )}
                        </label>
                        {substages && children.length > 0 && (
                          <ul className="mb-2 ml-6 mr-3.5 border-l border-border pl-3 sm:ml-[3.875rem]" aria-label={`Подэтапы: ${t.name}`}>
                            {children.map((child) => (
                              <li key={child.id}>
                                <label className={cn(
                                  "flex items-start gap-2 rounded-md px-2 py-1.5 text-sm",
                                  on ? "cursor-pointer hover:bg-muted/35" : "text-muted-foreground",
                                )}>
                                  <Checkbox
                                    className="mt-0.5 size-4 shrink-0"
                                    checked={on && !excludedSubstages.has(child.id)}
                                    disabled={!on}
                                    onCheckedChange={(checked) => substages.onToggle(child.id, checked === true)}
                                  />
                                  <span className="min-w-0 break-words">{child.name}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
