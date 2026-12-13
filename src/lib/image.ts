/**
 * Turns a photo from the camera or gallery into a small square JPEG data URL (center crop).
 * A 3-5 MB phone photo becomes ~20-40 KB, which keeps the database and traffic usage negligible.
 */
export async function resizeToSquareJpeg(file: File, size = 256, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Escolha um arquivo de imagem.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Não foi possível abrir esta imagem. Tente outra foto.'));
      image.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Seu navegador não conseguiu processar a foto.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Turns a photo into a 16:9 cover JPEG (center crop, at most 1200x675) for a pool's link page.
 * Keeps the upload around 100-200 KB whatever the original size.
 */
export async function resizeToCoverJpeg(file: File, width = 1200, height = 675, quality = 0.8): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Escolha um arquivo de imagem.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Não foi possível abrir esta imagem. Tente outra.'));
      image.src = objectUrl;
    });

    const targetRatio = width / height;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (sw / sh > targetRatio) sw = sh * targetRatio;
    else sh = sw / targetRatio;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;
    // Never upscale a small image: output at most the cropped source size
    const scale = Math.min(1, width / sw);
    const outW = Math.round(sw * scale);
    const outH = Math.round(sh * scale);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Seu navegador não conseguiu processar a imagem.');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * "Meus sonhos" photo: keeps the proportion, longest side at most `maxSide` px (800 by default, ~60-120 KB).
 * Lowers the quality step by step if needed so the result always fits `maxChars` (the server's limit).
 */
export async function resizeToMaxJpeg(file: File, maxSide = 800, maxChars = 195_000): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Escolha um arquivo de imagem.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Não foi possível abrir esta imagem. Tente outra foto.'));
      image.src = objectUrl;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const outW = Math.max(1, Math.round(img.naturalWidth * scale));
    const outH = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Seu navegador não conseguiu processar a foto.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    for (const quality of [0.7, 0.6, 0.5, 0.4]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= maxChars) return data;
    }
    throw new Error('Esta foto ficou grande demais. Tente outra imagem.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Both versions of a "Meus sonhos" photo: enlarged (up to 800 px) and square thumbnail (160 px). */
export async function prepareDreamPhoto(file: File): Promise<{ imageData: string; thumbData: string }> {
  const imageData = await resizeToMaxJpeg(file);
  const thumbData = await resizeToSquareJpeg(file, 160, 0.7);
  if (thumbData.length > 19_500) throw new Error('Não foi possível preparar esta foto. Tente outra imagem.');
  return { imageData, thumbData };
}
