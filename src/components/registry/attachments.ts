import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const storage = supabase.storage.from("lider-registry");

export type RegistryAttachment = {
  id: string;
  entry_id: string;
  file_name: string;
  size_bytes: number;
};

export function useRegistryAttachments(entryId: string) {
  return useQuery({
    queryKey: ["registry-attachments", entryId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("registry_attachments" as never)
        .select("id, entry_id, file_name, size_bytes")
        .eq("entry_id", entryId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as RegistryAttachment[];
    },
  });
}

export function useUploadRegistryAttachment(entryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const id = crypto.randomUUID();
      const path = `${entryId}/${id}`;
      const upload = await storage.upload(path, file, {
        contentType: file.type || "application/octet-stream",
      });
      if (upload.error) throw upload.error;

      const { error } = await supabase.from("registry_attachments" as never).insert({
        id,
        entry_id: entryId,
        file_name: file.name,
        size_bytes: file.size,
      } as never);
      if (error) {
        await storage.remove([path]);
        throw error;
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["registry-attachments", entryId] }),
  });
}

export async function downloadRegistryAttachment(file: RegistryAttachment) {
  const { data, error } = await storage.createSignedUrl(`${file.entry_id}/${file.id}`, 60);
  if (error) throw error;
  const url = new URL(data.signedUrl);
  url.searchParams.set("download", file.file_name);
  window.location.assign(url);
}

export function useDeleteRegistryAttachment(entryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const removed = await storage.remove([`${entryId}/${id}`]);
      if (removed.error) throw removed.error;

      const { error } = await supabase
        .from("registry_attachments" as never)
        .delete()
        .eq("entry_id", entryId)
        .eq("id", id);
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["registry-attachments", entryId] }),
  });
}
