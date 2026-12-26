// A picture for the avatar, made ready on the device: the middle of it, small, drawn anew. The original never leaves the device,
// and what a camera writes in it (where and when it was taken) stays behind with it.
import { PICTURE } from '@whitelark/core';
import { AccountError } from './client';

export async function smallPicture(file: Blob): Promise<string> {
  // Turned the right way up, as the camera held it. Fails on what the browser can't read.
  const image = await createImageBitmap(file).catch(() => {
    throw new AccountError('picture');
  });
  try {
    const side = Math.min(image.width, image.height),
      canvas = document.createElement('canvas');
    canvas.width = canvas.height = PICTURE.side;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; // behind a see-through one: a JPEG has no such thing
    ctx.fillRect(0, 0, PICTURE.side, PICTURE.side);
    ctx.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      PICTURE.side,
      PICTURE.side,
    );
    for (const quality of [0.85, 0.7, 0.5, 0.3]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= PICTURE.length) return url;
    }
    throw new AccountError('picture');
  } finally {
    image.close();
  }
}
