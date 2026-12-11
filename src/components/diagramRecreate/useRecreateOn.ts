import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { useStudioTrial } from '@/questionStudio/trial';
import { useWorksheetStore } from '@/store/worksheetStore';

/** Whether ✦ Recreate as diagram is offered here (k-0670): a develop build, the studio switch on, an editable paper. */
export function useRecreateOn(): boolean {
  const trial = useStudioTrial();
  const readOnly = useWorksheetStore((s) => s.readOnly);
  return RECREATE_AVAILABLE && trial && !readOnly;
}
