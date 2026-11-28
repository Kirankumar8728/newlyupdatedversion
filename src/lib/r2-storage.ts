import { processAndStoreImageLocally } from './local-image-processor';
import { uploadToR2, isR2CredentialsConfigured } from './r2';

interface R2UploadResult {
  success: boolean;
  r2Url?: string;
  key?: string;
  error?: string;
}

export function isR2Configured(): boolean {
  return isR2CredentialsConfigured();
}

export async function uploadRawToR2(key: string, buffer: Buffer): Promise<string> {
  return uploadToR2(key, buffer);
}

export async function uploadImageToR2(
  sourceImageUrl: string,
  imageKeyPrefix: string = 'group-icon',
  exactKeyOrPlatform?: string,
  platformOrIsAdult: string | boolean = 'whatsapp',
  isAdultFlag: boolean = false
): Promise<R2UploadResult> {
  const platform =
    typeof platformOrIsAdult === 'string'
      ? platformOrIsAdult
      : exactKeyOrPlatform && !exactKeyOrPlatform.includes('/')
      ? exactKeyOrPlatform
      : 'whatsapp';

  const isAdult =
    typeof platformOrIsAdult === 'boolean' ? platformOrIsAdult : Boolean(isAdultFlag);

  // 1. Process/Resize locally first
  const result = await processAndStoreImageLocally(sourceImageUrl, platform, imageKeyPrefix, isAdult);

  if (!result.success || !result.imageUrl) {
    return { success: false, error: result.error || 'Failed to process image.' };
  }

  // 2. If it's already an R2 URL, return as is
  if (result.imageUrl.includes('cdn.grouplinks.app')) {
    return { success: true, r2Url: result.imageUrl };
  }

  return { success: true, r2Url: result.imageUrl };
}
