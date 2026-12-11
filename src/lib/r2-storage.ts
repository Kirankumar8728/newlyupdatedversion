import { processAndStoreImageLocally } from './local-image-processor';
import { uploadToCdn, isCdnStorageConfigured } from './r2';

interface CdnUploadResult {
  success: boolean;
  r2Url?: string;
  cdnUrl?: string;
  key?: string;
  error?: string;
}

export function isR2Configured(): boolean {
  return isCdnStorageConfigured();
}

export async function uploadRawToR2(key: string, buffer: Buffer): Promise<string> {
  return uploadToCdn(key, buffer);
}

export async function uploadImageToR2(
  sourceImageUrl: string,
  imageKeyPrefix: string = 'group-icon',
  exactKeyOrPlatform?: string,
  platformOrIsAdult: string | boolean = 'whatsapp',
  isAdultFlag: boolean = false
): Promise<CdnUploadResult> {
  const platform =
    typeof platformOrIsAdult === 'string'
      ? platformOrIsAdult
      : exactKeyOrPlatform && !exactKeyOrPlatform.includes('/')
      ? exactKeyOrPlatform
      : 'whatsapp';

  const isAdult =
    typeof platformOrIsAdult === 'boolean' ? platformOrIsAdult : Boolean(isAdultFlag);

  // 1. Validate, resize to WebP, and store directly to cdn.grouplinks.app persistent storage
  const result = await processAndStoreImageLocally(sourceImageUrl, platform, imageKeyPrefix, isAdult);

  if (!result.success || !result.imageUrl) {
    return { success: false, error: result.error || 'Failed to process image.' };
  }

  return { success: true, r2Url: result.imageUrl, cdnUrl: result.imageUrl };
}
