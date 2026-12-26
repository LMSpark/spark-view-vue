import {expect,it} from 'vitest'
import {sha256} from '../index'

it('hashes only the selected bytes, including non-text octets',async()=>{
  const bytes = Uint8Array.of(1,0,255,2).subarray(1,3)
  const digest = await crypto.subtle.digest('SHA-256',Uint8Array.of(0,255))
  expect(await sha256(bytes)).toBe(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join(''))
  expect(await sha256('订单')).toBe(await sha256(new TextEncoder().encode('订单')))
})
