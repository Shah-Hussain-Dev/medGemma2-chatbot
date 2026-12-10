import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/src/config/appConfig';
import {
  processUploadedMedicalFile,
  validateMedicalFile,
} from '@/src/services/document/documentPipeline';
import { useChatStore } from '@/src/stores/chatStore';
import type { UploadedMedicalDocument } from '@/src/types/medical';

export interface UploadProgressItem {
  tempId: string;
  fileName: string;
  percent: number;
}

export function useMedicalUpload() {
  const [activeUploads, setActiveUploads] = useState<UploadProgressItem[]>([]);
  const addDocument = useChatStore((s) => s.addDocument);
  const stageDocumentId = useChatStore((s) => s.stageDocumentId);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const attachDocumentsToConversation = useChatStore((s) => s.attachDocumentsToConversation);

  const handleFiles = useCallback(
    async (files: File[]): Promise<UploadedMedicalDocument[]> => {
      if (files.length === 0) return [];

      const limitedFiles = files.slice(0, APP_CONFIG.maxFilesPerUpload);
      if (files.length > APP_CONFIG.maxFilesPerUpload) {
        toast.warning(
          `Only the first ${APP_CONFIG.maxFilesPerUpload} files were queued for local processing.`,
        );
      }

      const processedDocs: UploadedMedicalDocument[] = [];

      for (const file of limitedFiles) {
        const validation = validateMedicalFile(file);
        if (!validation.ok) {
          toast.error(`${file.name}: ${validation.error}`);
          continue;
        }

        const tempId = `${file.name}_${Date.now()}_${Math.random()}`;
        setActiveUploads((prev) => [...prev, { tempId, fileName: file.name, percent: 5 }]);

        try {
          const doc = await processUploadedMedicalFile(file, (percent) => {
            setActiveUploads((prev) =>
              prev.map((item) => (item.tempId === tempId ? { ...item, percent } : item)),
            );
          });

          addDocument(doc);
          stageDocumentId(doc.id);
          if (activeConversationId) {
            attachDocumentsToConversation(activeConversationId, [doc.id]);
          }
          processedDocs.push(doc);

          const findingsCount = doc.analysis.allFindings.length;
          if (doc.kind === 'pdf' && findingsCount > 0) {
            toast.success(
              `Parsed ${doc.name} locally (${findingsCount} lab value${findingsCount === 1 ? '' : 's'} extracted).`,
            );
          } else {
            toast.success(`Prepared ${doc.name} locally in browser memory.`);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unable to parse file.';
          toast.error(`${file.name}: ${message}`);
        } finally {
          setActiveUploads((prev) => prev.filter((item) => item.tempId !== tempId));
        }
      }

      return processedDocs;
    },
    [activeConversationId, addDocument, attachDocumentsToConversation, stageDocumentId],
  );

  return {
    activeUploads,
    isUploading: activeUploads.length > 0,
    handleFiles,
  };
}
