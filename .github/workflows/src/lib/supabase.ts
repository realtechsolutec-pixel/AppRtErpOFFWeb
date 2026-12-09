import {createClient, type SupabaseClient} from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('seu-projeto.supabase.co'),
);

// Initialize safely even if env vars are missing so the UI can show a helpful configuration guide
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);

/**
 * Compresses an image file to WebP via offscreen canvas and uploads it
 * to the `tecsec-midias` Supabase Storage bucket under `${ownerId}/${folder}/...`.
 */
export async function uploadImageAsWebP(
  file: File,
  ownerId: string,
  folder: 'logo' | 'os' | 'pecas',
  maxDim = 1280,
): Promise<string> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase não está configurado no ambiente.');
  }
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (PNG, JPG, WebP).');
  }

  const blob = await convertImageToWebP(file, maxDim, 0.85);
  const safeSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
  const path = `${ownerId}/${folder}/${safeSuffix}`;

  const {error: uploadError} = await supabase.storage
    .from('tecsec-midias')
    .upload(path, blob, {
      contentType: 'image/webp',
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) {
    throw uploadError;
  }

  const {data} = supabase.storage.from('tecsec-midias').getPublicUrl(path);
  return data.publicUrl;
}

async function convertImageToWebP(file: File, maxDim: number, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let {width, height} = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (result) => {
            URL.revokeObjectURL(objectUrl);
            if (result) {
              resolve(result);
            } else {
              resolve(file);
            }
          },
          'image/webp',
          quality,
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Não foi possível processar a imagem selecionada.'));
    };
    img.src = objectUrl;
  });
}

export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
