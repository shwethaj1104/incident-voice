import {afterEach,describe,it,expect,vi} from 'vitest';
import {api,json} from '../apps/web/src/api';
afterEach(()=>vi.unstubAllGlobals());
describe('API boundary',()=>{
 it('preserves actionable backend failures',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(json({detail:'Draft changed; refresh'}),{status:409})));await expect(api('/draft')).rejects.toThrow('Draft changed; refresh')});
 it('handles empty delete responses',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(null,{status:204})));await expect(api('/draft',{method:'DELETE'})).resolves.toBeUndefined()});
 it('does not send a content-type for multipart audio',async()=>{const fetcher=vi.fn().mockResolvedValue(new Response('{}'));vi.stubGlobal('fetch',fetcher);const body=new FormData();body.append('file',new Blob(['audio']));await api('/voice',{method:'POST',body});expect(fetcher.mock.calls[0][1].headers).toEqual({})});
});
