import { describe, expect, it } from 'vitest';
import { parseEnex, convertEnml } from '../src/lib/enex';
import { cleanHtml } from '../src/lib/html';
describe('ENEX migration',()=>{
 const fixture=`<?xml version="1.0"?><!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd"><en-export><note><title>Mi &amp; tu nota</title><created>20261213T120000Z</created><updated>20261214T120000Z</updated><tag>Ideas</tag><content><![CDATA[<en-note><p>Hola <b>mundo</b></p><en-media type="image/png" hash="5d41402abc4b2a76b9719d911017c592"/><en-todo checked="true"/>Comprar leche</en-note>]]></content><resource><data encoding="base64">aGVsbG8=</data><mime>image/png</mime><resource-attributes><file-name>hola.png</file-name></resource-attributes></resource></note></en-export>`;
 it('preserves metadata, dates, attachments, formatting and repeatable identities',()=>{
  const a=parseEnex(fixture)[0],b=parseEnex(fixture)[0];
  expect(a.title).toBe('Mi & tu nota');expect(a.tags).toEqual(['Ideas']);expect(a.created).toBe('2026-12-13T12:00:00.000Z');expect(a.hash).toBe(b.hash);expect(a.resources[0].bytes.toString()).toBe('hello');expect(a.warnings).toEqual([]);
  const html=convertEnml(a.content,new Map([[a.resources[0].hash,{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',mime:'image/png',name:'hola.png'}]]));
  expect(html).toContain('<b>mundo</b>');expect(html).toContain('/api/attachments/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');expect(html).toContain('checked');
 });
 it('rejects malformed exports and entity declarations',()=>{
  expect(()=>parseEnex('<en-export><note></en-export>')).toThrow();expect(()=>parseEnex('<!DOCTYPE x [<!ENTITY leak SYSTEM "file:///etc/passwd">]><en-export/>')).toThrow('entidades');expect(()=>parseEnex('<other/>')).toThrow('ENEX');
 });
 it('reports encrypted content, internal links and missing attachments',()=>{
  const a=parseEnex('<en-export><note><title>X</title><content><![CDATA[<en-note><en-crypt>ciphertext</en-crypt><a href="evernote:///x">Otro</a><en-media hash="missing"/></en-note>]]></content></note></en-export>')[0];
  expect(a.warnings.length).toBe(4);expect(convertEnml(a.content,new Map())).toContain('ciphertext');expect(convertEnml(a.content,new Map())).toContain('Adjunto no disponible');
 });
});
describe('HTML',()=>{
 it('removes scripts, event handlers, remote trackers and javascript URLs',()=>{
  const html=cleanHtml('<script>alert(1)</script><img src="https://tracker.test/x" onerror="alert(2)"><a href="javascript:alert(3)">X</a><iframe src="https://evil.test"></iframe><p>Seguro</p>');
  expect(html).not.toContain('script');expect(html).not.toContain('onerror');expect(html).not.toContain('tracker.test');expect(html).not.toContain('iframe');expect(html).toContain('<p>Seguro</p>');
 });
});

it('preserves editable table spans and widths without arbitrary styles',()=>{
 const html=cleanHtml('<p><s>Tachado</s></p><table><tbody><tr><th colspan="2" colwidth="100,150" style="background:red">Cabecera</th></tr><tr><td rowspan="2" colwidth="99999">Dato</td><td colwidth="bad">Otro</td></tr></tbody></table>');
 expect(html).toContain('<s>Tachado</s>');expect(html).toContain('colspan="2"');expect(html).toContain('rowspan="2"');expect(html).toContain('colwidth="100,150"');expect(html).not.toContain('99999');expect(html).not.toContain('bad');expect(html).not.toContain('style=');
});
