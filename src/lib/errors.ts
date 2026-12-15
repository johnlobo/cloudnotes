export class HttpError extends Error { constructor(public status:number,message:string) {super(message);} }
export function assert(value:unknown,message:string):asserts value {if(!value)throw new HttpError(400,message);}
export function text(value:unknown,max=200):string {assert(typeof value==='string'&&value.trim().length>0&&value.length<=max,`Texto obligatorio (máximo ${max} caracteres)`);return value.trim();}
