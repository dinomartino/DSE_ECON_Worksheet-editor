import { reviewAvailable } from '@/components/studio/review/available';

/**
 * Where Export for troubleshooting (u-tu9w) shows and the action log records: exactly where the
 * studio's Export for review does (`studio/review/available.ts`, k-0598): a develop build only,
 * never a release build (u-u4av); in the desktop app, or a browser on a develop build whose
 * storage holds `econgen.studioReview.web` = `1` (the screenshot scripts set it).
 */
export const devReportAvailable = (): boolean => reviewAvailable();
