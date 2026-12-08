import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { FolderOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProfile } from "@/lib/profile";
import { canChangeStageStatus, canCloseStage, canReopenClosedStage } from "@/lib/permissions";
import { showError } from "@/lib/format";
import { formatDateTime } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge, type ObjectStage, type StageCondition } from "../data";

type Action = { to: string; label: string; primary?: boolean };

const WORKING = ["in_work", "sent", "waiting_visit", "on_approval"];

/** Какие кнопки показывать при текущем статусе (ТЗ 7.6). */
function actionsFor(status: string): Action[] {
  if (status === "not_started") return [{ to: "in_work", label: "Взять в работу", primary: true }];
  if (WORKING.includes(status)) {
    return [
      { to: "sent", label: "Отправлено" },
      { to: "waiting_visit", label: "Ожидание выезда" },
      { to: "on_approval", label: "На согласовании" },
      { to: "on_review", label: "Готово — на проверку", primary: true },
    ].filter((a) => a.to !== status);
  }
  return [];
}

/** Компактная карточка справа: статус + действия. */
export function StageStatusBar({
  stage,
  conditions,
  onChanged,
  idFolderMissing = 0,
}: {
  stage: ObjectStage;
  conditions: StageCondition[];
  onChanged: () => void;
  /** Неотмеченные условия «в папку ИД» по объекту (для критичных этапов). */
  idFolderMissing?: number;
}) {
  const me = useProfile();
  const [returning, setReturning] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");

  const setStatus = useMutation({
    mutationFn: async ({ to, comment }: { to: string; comment?: string }) => {
      if (to === "in_work" && stage.status_code === "not_started" && !stage.executor_id) {
        const { error: assignErr } = await supabase
          .from("object_stages")
          .update({ executor_id: me.id })
          .eq("id", stage.id);
        if (assignErr) throw assignErr;
      }
      const args: { p_stage_id: string; p_status: string; p_comment?: string } = {
        p_stage_id: stage.id,
        p_status: to,
      };
      if (comment) args.p_comment = comment;
      const { error } = await supabase.rpc("stage_set_status", args);
      if (error) throw error;
      return to;
    },
    onSuccess: (to) => {
      toast.success(
        to === "closed"
          ? "Этап закрыт"
          : to === "in_work" && stage.is_closed
            ? "Этап возвращён в работу"
            : to === "in_work" && stage.status_code === "on_review"
              ? "Возвращён на доработку"
              : "Статус изменён",
      );
      setReturning(false);
      setReopening(false);
      setReason("");
      onChanged();
    },
    onError: showError,
  });

  if (stage.is_excluded) {
    return (
      <Bar>
        <p className="text-sm text-muted-foreground">Этап исключён из работы на этом объекте.</p>
      </Bar>
    );
  }

  if (stage.status_code === "closed") {
    const canReopen = canReopenClosedStage(me, stage);
    const pending = setStatus.isPending;
    return (
      <>
        <Bar>
          <Head status={<StatusBadge name={stage.status_name} color={stage.status_color} />} />
          <p className="text-sm text-success">Закрыт {stage.closed_at ? formatDateTime(stage.closed_at) : ""}</p>
          {canReopen ? (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setReopening(true)}
              className="h-9 w-full text-sm"
            >
              Вернуть в работу
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">Редактировать или вернуть может только администратор.</p>
          )}
        </Bar>

        <Dialog open={reopening} onOpenChange={setReopening}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-base">Вернуть этап в работу</DialogTitle>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!reason.trim()) {
                  toast.error("Укажите причину возврата");
                  return;
                }
                setStatus.mutate({ to: "in_work", comment: reason.trim() });
              }}
            >
              <Textarea
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Почему возвращаем закрытый этап — обязательно"
                rows={4}
                className="text-sm"
              />
              <div className="flex gap-3">
                <Button type="submit" disabled={pending} className="h-9 flex-1 text-sm">
                  Вернуть в работу
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReopening(false)}
                  className="h-9 flex-1 text-sm"
                >
                  Отмена
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const missing = conditions.filter((c) => c.is_required && !c.is_done);
  const missingText = missing.length
    ? `Не выполнены: ${missing.map((c) => `«${c.title}»`).join(", ")}`
    : "";
  const idFolderBlocked = !!stage.requires_id_folder_complete && idFolderMissing > 0;
  const idFolderText = idFolderBlocked
    ? `Папка ИД неполная: не отмечено позиций ${idFolderMissing}`
    : "";
  const canWork = canChangeStageStatus(me, stage);
  const canClose = canCloseStage(me, stage);
  const actions = canWork ? actionsFor(stage.status_code) : [];
  const primary = actions.filter((a) => a.primary);
  const secondary = actions.filter((a) => !a.primary);
  const pending = setStatus.isPending;

  return (
    <>
      <Bar>
        <Head status={<StatusBadge name={stage.status_name} color={stage.status_color} />} />

        <div className="flex flex-col gap-1.5">
          {secondary.length > 0 && (
            <Select key={stage.status_code} onValueChange={(to) => setStatus.mutate({ to })} disabled={pending}>
              <SelectTrigger className="h-8 text-xs text-muted-foreground">
                <SelectValue placeholder="Промежуточный статус" />
              </SelectTrigger>
              <SelectContent>
                {secondary.map((a) => (
                  <SelectItem key={a.to} value={a.to} className="text-sm">
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {primary.map((a) => {
            const blocked =
              a.to === "on_review" && (missing.length > 0 || idFolderBlocked);
            const title = blocked
              ? [missing.length > 0 ? missingText : null, idFolderText].filter(Boolean).join(". ")
              : undefined;
            return (
              <Button
                key={a.to}
                disabled={blocked || pending}
                title={title}
                onClick={() => setStatus.mutate({ to: a.to })}
                className="h-9 w-full text-sm"
              >
                {a.label}
              </Button>
            );
          })}

          {stage.status_code === "on_review" && (
            <>
              <Button
                disabled={!canClose || pending || idFolderBlocked}
                title={
                  !canClose
                    ? "Закрыть этап может только адресат или администратор"
                    : idFolderBlocked
                      ? idFolderText
                      : undefined
                }
                onClick={() => setStatus.mutate({ to: "closed" })}
                className="h-9 w-full bg-success text-sm text-success-foreground hover:bg-success/90"
              >
                Принять и закрыть
              </Button>
              {canClose && (
                <Button
                  variant="ghost"
                  onClick={() => setReturning(true)}
                  className="h-8 w-full text-xs text-warning hover:text-warning"
                >
                  Вернуть на доработку
                </Button>
              )}
            </>
          )}

          {!canWork && stage.status_code !== "on_review" && (
            <p className="text-xs text-muted-foreground">Статус меняет исполнитель или соисполнитель.</p>
          )}
          {stage.status_code === "on_review" && !canClose && (
            <p className="text-xs text-muted-foreground">Принять или вернуть может только адресат.</p>
          )}
          {idFolderBlocked && (
            <div className="space-y-1.5">
              <p className="text-xs text-warning">
                Для этого этапа нужна полная папка ИД по объекту ({idFolderMissing} не отмечено).
              </p>
              <Button asChild variant="outline" size="sm" className="h-8 w-full gap-1.5 text-xs">
                <Link
                  to="/objects/$id"
                  params={{ id: stage.object_id }}
                  search={{ tab: "id_folder" }}
                >
                  <FolderOpen className="size-3.5" />
                  Открыть папку ИД
                </Link>
              </Button>
            </div>
          )}
        </div>
      </Bar>

      <Dialog open={returning} onOpenChange={setReturning}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-base">Вернуть на доработку</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) {
                toast.error("Укажите причину возврата");
                return;
              }
              setStatus.mutate({ to: "in_work", comment: reason.trim() });
            }}
          >
            <Textarea
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Что нужно исправить — обязательно"
              rows={4}
              className="text-sm"
            />
            <div className="flex gap-3">
              <Button type="submit" disabled={pending} className="h-9 flex-1 text-sm">
                Вернуть
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReturning(false)}
                className="h-9 flex-1 text-sm"
              >
                Отмена
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Head({ status }: { status: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Ход этапа</span>
      {status}
    </div>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
      {children}
    </div>
  );
}
