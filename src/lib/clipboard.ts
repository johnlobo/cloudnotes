export const INLINE_IMAGE_TYPES=['image/png','image/jpeg','image/gif','image/webp','image/avif'];
export type UploadedImage={id:string;name:string;mime:string};

/** A browser may expose the same image in both items and files; read it only once. */
export function clipboardImages(data:DataTransfer|null):File[]{
 if(!data)return [];
 const items=Array.from(data.items||[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter((file):file is File=>!!file&&file.type.startsWith('image/'));
 return items.length?items:Array.from(data.files||[]).filter(file=>file.type.startsWith('image/'));
}
