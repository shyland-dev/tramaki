import { RenderMode, ServerRoute } from '@angular/ssr';

// Site estático: toda rota é pré-renderizada no build.
export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Prerender }];
