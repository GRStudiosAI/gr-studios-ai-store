import { GR_API_BASE } from '../config/api';
import { auth } from './firebase';

export interface UploadedStoreMedia {
  objectKey: string;
  publicUrl?: string;
  variantObjectKeys?: string[];
  variantUrls?: string[];
}

interface UploadTicket {
  uploadUrl: string;
  objectKey: string;
  contentType: string;
}

async function storeApi<T>(path: string, body: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to upload Store files.');

  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await user.getIdToken()}`,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Store media request failed with HTTP ${response.status}.`);
  }
  return data;
}

function uploadToR2(ticket: UploadTicket, file: File, onProgress?: (progress: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', ticket.uploadUrl);
    request.setRequestHeader('Content-Type', ticket.contentType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error(`R2 upload failed with HTTP ${request.status}. Check the bucket CORS configuration and try again.`));
      }
    };
    request.onerror = () => reject(new Error('R2 upload could not connect. Check the bucket CORS configuration and try again.'));
    request.onabort = () => reject(new Error('R2 upload was cancelled.'));
    request.send(file);
  });
}

export async function uploadStoreMedia(
  file: File,
  onProgress?: (progress: number) => void
): Promise<UploadedStoreMedia> {
  const isImage = file.type.startsWith('image/');
  const kind = isImage ? 'image' : 'download';
  if (!isImage && !file.name.toLowerCase().endsWith('.zip')) {
    throw new Error('Store uploads support product images and ZIP downloads only.');
  }
  const fallbackContentType = isImage
    ? ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' } as Record<string, string>)[file.name.split('.').pop()?.toLowerCase() || '']
    : 'application/zip';
  const contentType = file.type || fallbackContentType;
  if (!contentType) throw new Error('Choose a JPG, PNG, WebP, GIF, or ZIP file.');
  const maxSize = isImage ? 15 * 1024 * 1024 : 512 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxSize) {
    throw new Error(isImage ? 'Product images must be no larger than 15 MB.' : 'Digital downloads must be no larger than 512 MB.');
  }

  const ticket = await storeApi<UploadTicket>((GR_API_BASE + '/store/api/store/media/upload-url'), {
    kind,
    filename: file.name,
    contentType,
    size: file.size,
  });
  await uploadToR2(ticket, file, onProgress);

  if (kind === 'download') return { objectKey: ticket.objectKey };

  const result = await storeApi<{ publicUrl: string; variantObjectKeys: string[]; variantUrls: string[] }>(
    (GR_API_BASE + '/store/api/store/media/finalize-image'),
    { objectKey: ticket.objectKey }
  );
  return {
    objectKey: ticket.objectKey,
    publicUrl: result.publicUrl,
    variantObjectKeys: result.variantObjectKeys,
    variantUrls: result.variantUrls,
  };
}
