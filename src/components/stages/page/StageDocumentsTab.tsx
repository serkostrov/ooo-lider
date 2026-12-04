import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listFiles, type FileRow } from "@/lib/files";
import { useProfile } from "@/lib/profile";
import { canDeleteStageFile } from "@/lib/permissions";
import { Skeleton } from "@/components/ui/skeleton";
import type { ObjectStage } from "../data";
import { FileList, StageFilesDropZones } from "./FileButtons";

/** Документы этапа: черновик на согласование и подписанный скан, обе версии хранятся (ТЗ 7.6). */
export function StageDocumentsTab({ stage, readOnly = false }: { stage: ObjectStage; readOnly?: boolean }) {
  const me = useProfile();
  const qc = useQueryClient();
  const key = ["stage-files", stage.id];
  const { data: files = [], isLoading } = useQuery({
    queryKey: key,
    queryFn: () => listFiles("stage", [stage.id]),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["history"] });
  };
  const canRemove = (f: FileRow) => canDeleteStageFile(me, stage, f);

  const list = isLoading ? (
    <FileSkeleton />
  ) : files.length === 0 ? (
    <p className={readOnly ? "text-sm text-muted-foreground" : "text-center text-sm text-muted-foreground"}>
      {readOnly ? "Документов нет" : "Документов пока нет — перетащите или выберите файлы"}
    </p>
  ) : (
    <FileList files={files} showKind canRemove={canRemove} onRemoved={refresh} />
  );

  if (readOnly) {
    return <div className="space-y-3">{list}</div>;
  }

  return (
    <div className="space-y-3">
      <StageFilesDropZones objectId={stage.object_id} entityId={stage.id} onUploaded={refresh}>
        {list}
      </StageFilesDropZones>
    </div>
  );
}

function FileSkeleton() {
  return (
    <ul className="divide-y overflow-hidden rounded-md border border-border bg-card">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-3">
          <Skeleton height={16} width={16} borderRadius={4} />
          <Skeleton height={16} width={`${45 + i * 12}%`} containerClassName="flex-1" />
          <Skeleton height={12} width={96} />
        </li>
      ))}
    </ul>
  );
}
