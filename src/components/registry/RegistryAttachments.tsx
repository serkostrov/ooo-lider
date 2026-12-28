import { useRef, useState } from "react";
import { Download, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { formatSize } from "@/lib/files";
import { showError } from "@/lib/format";
import {
  downloadRegistryAttachment,
  useRegistryAttachments,
  useDeleteRegistryAttachment,
  type RegistryAttachment,
  useUploadRegistryAttachment,
} from "./attachments";

export function RegistryAttachments({ entryId }: { entryId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const files = useRegistryAttachments(entryId);
  const upload = useUploadRegistryAttachment(entryId);
  const remove = useDeleteRegistryAttachment(entryId);
  const [selectedFile, setSelectedFile] = useState<RegistryAttachment | null>(null);

  return (
    <section aria-label="Вложения" className="space-y-2 rounded-lg border p-3">
      <h2 className="text-sm font-medium">Вложения</h2>
      {files.isPending && <p className="text-sm text-muted-foreground">Загрузка файлов…</p>}
      {files.isError && (
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          onClick={() => void files.refetch()}
        >
          Не удалось загрузить список. Повторить
        </Button>
      )}
      {!!files.data?.length && (
        <ul className="space-y-1">
          {files.data.map((file) => (
            <li key={file.id} className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex min-w-0 items-center gap-2 text-sm text-primary hover:underline"
                title={`Скачать ${file.file_name}`}
                onClick={() => void downloadRegistryAttachment(file).catch(showError)}
              >
                <Download className="size-4 shrink-0" />
                <span className="truncate">{file.file_name}</span>
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatSize(file.size_bytes)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ml-auto size-8 shrink-0 text-muted-foreground hover:text-destructive"
                aria-label={`Удалить ${file.file_name}`}
                onClick={() => setSelectedFile(file)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) {
            upload.mutate(file, {
              onSuccess: () => toast.success("Файл прикреплён"),
              onError: showError,
            });
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={upload.isPending}
        onClick={() => input.current?.click()}
      >
        <Paperclip className="size-4" />
        {upload.isPending ? "Загрузка…" : "Прикрепить файл"}
      </Button>
      <AlertDialog
        open={selectedFile !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setSelectedFile(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить файл?</AlertDialogTitle>
            <AlertDialogDescription className="break-all">
              Файл «{selectedFile?.file_name}» будет удалён из записи.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (!selectedFile) return;
                remove.mutate(selectedFile.id, {
                  onSuccess: () => {
                    setSelectedFile(null);
                    toast.success("Файл удалён");
                  },
                  onError: showError,
                });
              }}
            >
              {remove.isPending ? "Удаление…" : "Удалить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
