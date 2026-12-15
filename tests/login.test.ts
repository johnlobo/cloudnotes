import { describe, expect, it } from 'vitest';
import { LoginStore, LOGIN_TTL } from '../src/lib/login';
describe('server-side OAuth state and PKCE binding',()=>{
 it('requires the originating browser cookie and the correct OAuth state',()=>{
  const store=new LoginStore(),a=store.create('verifier-a','https://notes.test/auth/callback'),b=store.create('verifier-b','https://notes.test/auth/callback');
  expect(store.consume(undefined,a.state)).toBeNull();expect(store.consume(b.id,a.state)).toBeNull();expect(store.consume(a.id,'wrong')).toBeNull();
  expect(store.consume(a.id,a.state)?.verifier).toBe('verifier-a');expect(store.consume(a.id,a.state)).toBeNull();expect(store.consume(b.id,b.state)?.verifier).toBe('verifier-b');
 });
 it('rejects expired state and never reuses a completed login',()=>{
  let now=100;const store=new LoginStore(()=>now),pending=store.create('secret-verifier','https://notes.test/auth/callback');now+=LOGIN_TTL*1000;
  expect(store.consume(pending.id,pending.state)).toBeNull();
 });
});
