import test from 'node:test';
import assert from 'node:assert';

import { normalizeSourcePath } from '../lib/content/source-path.js';

// Paths whose result differs from main (main's result in the comment). Main
// ran every root-folder rule on the previous rule's output, so later rules cut
// the path again (src/components/… → components/…).
const differsFromMain = [
  ['src/components/Card.tsx', 'src/components/Card.tsx'], // main: components/Card.tsx
  ['/Users/me/proj/src/components/Card.tsx', 'src/components/Card.tsx'], // main: components/Card.tsx
  ['/Users/me/proj/src/features/cart/components/Item.tsx', 'src/features/cart/components/Item.tsx'], // main: components/Item.tsx
  ['/Users/me/proj/src/pages/index.tsx', 'src/pages/index.tsx'], // main: pages/index.tsx
  ['/Users/me/proj/src/styles/main.css', 'src/styles/main.css'], // main: styles/main.css
  ['/Users/me/proj/src/assets/logo.svg', 'src/assets/logo.svg'], // main: assets/logo.svg
  ['/Users/me/proj/src/app/dashboard/page.tsx', 'src/app/dashboard/page.tsx'], // main: app/dashboard/page.tsx
  ['[project]/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['src/app/layout.tsx', 'src/app/layout.tsx'], // main: app/layout.tsx
  ['/Users/me/proj/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['./src/components/Card.tsx', 'src/components/Card.tsx'], // main: components/Card.tsx
  ['/app/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/Users/me/src/proj/src/components/Card.tsx', 'src/components/Card.tsx'], // main: components/Card.tsx
  ['C:\\Users\\me\\proj\\src\\components\\Card.tsx', 'src/components/Card.tsx'], // main: C:\Users\me\proj\src\components\Card.tsx
  ['/home/me/shop/app/assets/stylesheets/main.css', 'app/assets/stylesheets/main.css'], // main: assets/stylesheets/main.css
  ['/Users/me/app/assets/x.tsx', 'app/assets/x.tsx'], // main: assets/x.tsx
  ['/Users/me/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/app/lib/utils.ts', 'lib/utils.ts'], // main: app/lib/utils.ts
  ['src/components/app/Header.tsx', 'src/components/app/Header.tsx'], // main: app/Header.tsx
  ['src/features/app/X.tsx', 'src/features/app/X.tsx'], // main: app/X.tsx
  ['/Users/me/proj/src/components/app/Header.tsx', 'src/components/app/Header.tsx'], // main: app/Header.tsx
  ['webpack://_N_E/./src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/app/x.ts', 'x.ts'], // main: app/x.ts
  ['app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['app/frontend/components/X.tsx', 'app/frontend/components/X.tsx'], // main: components/X.tsx
  ['app/javascript/components/X.jsx', 'app/javascript/components/X.jsx'], // main: components/X.jsx
  ['apps/web/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['assets/js/app.js', 'assets/js/app.js'], // main: js/app.js
  ['src/app/(auth)/login/page.tsx', 'src/app/(auth)/login/page.tsx'], // main: app/(auth)/login/page.tsx
  ['src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['src/js/x.js', 'src/js/x.js'], // main: js/x.js
  ['src/pages/index.tsx', 'src/pages/index.tsx'], // main: pages/index.tsx
  ['static/js/main.js', 'static/js/main.js'], // main: js/main.js
  ['web/app/components/X.tsx', 'app/components/X.tsx'], // main: components/X.tsx
  ['src/app/components/X.tsx', 'src/app/components/X.tsx'], // main: components/X.tsx
  ['src/app/settings/app/page.tsx', 'src/app/settings/app/page.tsx'], // main: app/page.tsx
  ['src/lib/app/x.ts', 'src/lib/app/x.ts'], // main: app/x.ts
  ['src/styles/a.css', 'src/styles/a.css'], // main: styles/a.css
  ['static/js/x.js', 'static/js/x.js'], // main: js/x.js
  ['/usr/src/proj/lib/x.ts', '/usr/src/proj/lib/x.ts'], // main: src/proj/lib/x.ts
  ['/usr/app/src/components/Card.tsx', 'src/components/Card.tsx'], // main: components/Card.tsx
  ['/workspace/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['/workspaces/shop/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/app/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['/app/app/javascript/components/X.jsx', 'app/javascript/components/X.jsx'], // main: components/X.jsx
  ['/rails/app/javascript/components/X.jsx', 'app/javascript/components/X.jsx'], // main: components/X.jsx
  ['/usr/src/app/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['/home/node/app/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['/Users/me/code/app/app/components/Nav.tsx', 'app/components/Nav.tsx'], // main: components/Nav.tsx
  ['/Users/me/src/shop/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['C:\\Users\\me\\proj\\app\\page.tsx', 'app/page.tsx'], // main: C:\Users\me\proj\app\page.tsx
  ['C:\\Users\\me\\proj\\components\\Nav.tsx', 'components/Nav.tsx'], // main: C:\Users\me\proj\components\Nav.tsx
  ['C:\\Users\\me\\src\\shop\\components\\Nav.tsx', 'components/Nav.tsx'], // main: C:\Users\me\src\shop\components\Nav.tsx
  ['C:\\dev\\shop\\src\\App.vue', 'src/App.vue'], // main: C:\dev\shop\src\App.vue
  ['/Users/me/mono/apps/web/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/Users/me/proj/app/components/ui/button.tsx', 'app/components/ui/button.tsx'], // main: components/ui/button.tsx
  ['/Users/me/proj/app/styles/app.css', 'app/styles/app.css'], // main: styles/app.css
  ['/Users/me/proj/app/assets/images/a.png', 'app/assets/images/a.png'], // main: assets/images/a.png
  ['/Users/me/proj/app/javascript/components/X.jsx', 'app/javascript/components/X.jsx'], // main: components/X.jsx
  ['/Users/me/proj/app/frontend/components/X.vue', 'app/frontend/components/X.vue'], // main: components/X.vue
  ['/Users/me/proj/src/lib/components/Nav.svelte', 'src/lib/components/Nav.svelte'], // main: components/Nav.svelte
  ['/Users/me/proj/src/components/HelloWorld.vue', 'src/components/HelloWorld.vue'], // main: components/HelloWorld.vue
  ['/Users/me/proj/app/components/AppHeader.vue', 'app/components/AppHeader.vue'], // main: components/AppHeader.vue
  ['/Users/me/proj/apps/web/src/components/X.tsx', 'src/components/X.tsx'], // main: components/X.tsx
  ['/home/me/src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
  ['/home/me/projects/app/lib/x.ts', 'lib/x.ts'], // main: app/lib/x.ts
  ['C:\\work\\proj\\app\\page.tsx', 'app/page.tsx'], // main: C:\work\proj\app\page.tsx
  ['c:\\Users\\me\\app\\src\\x.tsx', 'src/x.tsx'], // main: c:\Users\me\app\src\x.tsx
  ['/usr/src/app/page.tsx', 'page.tsx'], // main: app/page.tsx
  ['my-app/src/components/Card.jsx', 'src/components/Card.jsx'], // main: components/Card.jsx
  ['[project]/my-app/src/components/Card.jsx', 'src/components/Card.jsx'], // main: components/Card.jsx
  ['/Users/me/proj/src/pages/app/index.tsx', 'src/pages/app/index.tsx'], // main: app/index.tsx
  ['webpack-internal:///(app-pages-browser)/./src/app/page.tsx', 'src/app/page.tsx'], // main: app/page.tsx
];

// Paths main already got right; they must stay that way (Docker WORKDIRs,
// /usr/src/<repo>, GOPATH, repos under ~/src, monorepos, Rails, Django, …).
const unchangedFromMain = [
  ['src/App.tsx?t=1712345', 'src/App.tsx'],
  ['/Users/me/proj/app/dashboard/page.tsx', 'app/dashboard/page.tsx'],
  ['[project]/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/proj/components/Card.tsx', 'components/Card.tsx'],
  ['/Users/me/proj/pages/index.tsx', 'pages/index.tsx'],
  ['./components/Card.tsx', 'components/Card.tsx'],
  ['/app/src/App.tsx', 'src/App.tsx'],
  ['/app/src/lib/utils.ts', 'src/lib/utils.ts'],
  ['/app/pages/index.tsx', 'pages/index.tsx'],
  ['/app/components/Card.tsx', 'components/Card.tsx'],
  ['/app/app/views/products/index.html.erb', 'app/views/products/index.html.erb'],
  ['/usr/src/app/src/App.tsx', 'src/App.tsx'],
  ['/usr/src/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/mono/packages/app/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/mono/app/src/hooks/useX.ts', 'src/hooks/useX.ts'],
  ['/Users/me/src/proj/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/src/proj/components/Card.tsx', 'components/Card.tsx'],
  ['/Users/me/src/github.com/acme/web/components/Nav.jsx', 'components/Nav.jsx'],
  ['/home/me/src/proj/pages/index.tsx', 'pages/index.tsx'],
  ['/Users/me/src/site/templates/x.html', 'templates/x.html'],
  ['C:/Users/me/src/proj/components/Card.tsx', 'components/Card.tsx'],
  ['/home/me/shop/app/views/products/index.html.erb', 'app/views/products/index.html.erb'],
  ['/home/me/site/blog/templates/blog/post.html', 'templates/blog/post.html'],
  ['/var/www/site/public/index.html', 'public/index.html'],
  ['/var/www/site/styles/main.css#x', 'styles/main.css'],
  ['lib/utils.ts?v=2', 'lib/utils.ts'],
  ['/Users/me/src/proj/lib/utils.ts', 'src/proj/lib/utils.ts'],
  ['/home/app/src/App.tsx', 'src/App.tsx'],
  ['/home/node/src/lib/utils.ts', 'src/lib/utils.ts'],
  ['/Users/me/go/src/github.com/acme/web/components/Nav.jsx', 'components/Nav.jsx'],
  ['/Users/me/dev/src/proj/components/Nav.tsx', 'components/Nav.tsx'],
  ['/opt/src/proj/pages/index.tsx', 'pages/index.tsx'],
  ['/home/node/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/srv/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/var/www/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/mono/apps/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/mono/packages/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/projects/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/proj/app/public/index.html', 'public/index.html'],
  ['/srv/site/app/templates/x.html', 'templates/x.html'],
  ['/Users/me/proj/app/static/main.css', 'static/main.css'],
  ['/proj/lib/utils.ts', '/proj/lib/utils.ts'],
  ['/home/node/app/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/proj/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/Users/me/src/proj/main.ts', 'src/proj/main.ts'],
  ['/workspaces/web/components/Nav.tsx', 'components/Nav.tsx'],
  ['/@fs/Users/me/mono/packages/ui/src/Button.tsx', 'src/Button.tsx'],
  ['[project]/app/(auth)/page.tsx', 'app/(auth)/page.tsx'],
  ['app/lib/x.ts', 'app/lib/x.ts'],
  ['app/page.tsx', 'app/page.tsx'],
  ['app/pages/x.tsx', 'pages/x.tsx'],
  ['app/root.tsx', 'app/root.tsx'],
  ['app/routes/home.tsx', 'app/routes/home.tsx'],
  ['app/src/x.ts', 'src/x.ts'],
  ['app/x.ts', 'app/x.ts'],
  ['apps/web/app/page.tsx', 'app/page.tsx'],
  ['client/src/App.tsx', 'src/App.tsx'],
  ['components/Nav.tsx', 'components/Nav.tsx'],
  ['components/ui/button.tsx', 'components/ui/button.tsx'],
  ['features/cart/components/Item.tsx', 'components/Item.tsx'],
  ['frontend/src/App.tsx', 'src/App.tsx'],
  ['http://localhost:5173/src/App.tsx?t=1', 'src/App.tsx'],
  ['lib/utils.ts', 'lib/utils.ts'],
  ['packages/ui/src/Button.tsx', 'src/Button.tsx'],
  ['pages/api/x.ts', 'pages/api/x.ts'],
  ['pages/index.tsx', 'pages/index.tsx'],
  ['public/index.html', 'public/index.html'],
  ['resources/js/app.tsx', 'js/app.tsx'],
  ['resources/js/Pages/Home.tsx', 'js/Pages/Home.tsx'],
  ['src/a#b/c.tsx', 'src/a'],
  ['src/App.tsx', 'src/App.tsx'],
  ['src/lib/utils.ts', 'src/lib/utils.ts'],
  ['src/main.tsx', 'src/main.tsx'],
  ['styles/main.css', 'styles/main.css'],
  ['templates/x.html', 'templates/x.html'],
  ['ui/app/page.tsx', 'app/page.tsx'],
  ['app/(auth)/login/page.tsx', 'app/(auth)/login/page.tsx'],
  ['app/src/main.ts', 'src/main.ts'],
  ['app/views/a.erb', 'app/views/a.erb'],
  ['apps/web/src/App.tsx', 'src/App.tsx'],
  ['public/x.html', 'public/x.html'],
  ['web/app/page.tsx', 'app/page.tsx'],
  ['/usr/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/code/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/root/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/data/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/home/app/app/page.tsx', 'app/page.tsx'],
  ['/home/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/Desktop/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/workspace/app/page.tsx', 'app/page.tsx'],
  ['/root/src/shop/components/Nav.tsx', 'components/Nav.tsx'],
  ['/mnt/c/Users/me/src/shop/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/Documents/src/shop/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/src/app/components/Nav.tsx', 'components/Nav.tsx'],
  ['/usr/app/app/page.tsx', 'app/page.tsx'],
  ['/usr/app/styles/globals.css', 'styles/globals.css'],
  ['/usr/app/pages/index.tsx', 'pages/index.tsx'],
  ['/home/app/web/components/Nav.tsx', 'components/Nav.tsx'],
  ['/home/app/web/app/page.tsx', 'app/page.tsx'],
  ['/workspace/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/workspace/app/views/home/index.html.erb', 'app/views/home/index.html.erb'],
  ['/workspace/components/Nav.tsx', 'components/Nav.tsx'],
  ['/workspaces/shop/app/page.tsx', 'app/page.tsx'],
  ['/app/app/page.tsx', 'app/page.tsx'],
  ['/app/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/app/app/views/x.erb', 'app/views/x.erb'],
  ['/rails/app/views/x.erb', 'app/views/x.erb'],
  ['/usr/src/app/app/page.tsx', 'app/page.tsx'],
  ['/home/node/app/app/page.tsx', 'app/page.tsx'],
  ['/var/www/html/src/App.vue', 'src/App.vue'],
  ['/Users/me/Desktop/app/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/Desktop/app/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/src/shop/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/src/shop/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/src/shop/app/lib/utils.ts', 'app/lib/utils.ts'],
  ['/Users/me/src/acme/shop/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/src/acme/shop/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/go/src/github.com/acme/web/src/App.jsx', 'src/App.jsx'],
  ['C:/Users/me/proj/src/lib/Counter.svelte', 'src/lib/Counter.svelte'],
  ['/Users/me/mono/apps/web/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/mono/apps/web/components/Nav.tsx', 'components/Nav.tsx'],
  ['/Users/me/mono/packages/ui/src/Button.tsx', 'src/Button.tsx'],
  ['/Users/me/mono/packages/ui/components/Button.tsx', 'components/Button.tsx'],
  ['/Users/me/mono/apps/app/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/proj/app/root.tsx', 'app/root.tsx'],
  ['/Users/me/proj/src/routes/+page.svelte', 'src/routes/+page.svelte'],
  ['/Users/me/proj/src/views/Home.vue', 'src/views/Home.vue'],
  ['/Users/me/proj/pages/index.vue', 'pages/index.vue'],
  ['/Users/me/proj/components/AppHeader.vue', 'components/AppHeader.vue'],
  ['/Users/me/proj/app/app.vue', 'app/app.vue'],
  ['/Users/me/proj/packages/ui/src/Button.tsx', 'src/Button.tsx'],
  ['/Users/me/proj/apps/web/app/page.tsx', 'app/page.tsx'],
  ['apps/admin/app/(dash)/page.tsx', 'app/(dash)/page.tsx'],
  ['/Users/me/proj/src/components/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/proj/src/app/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/my-src/proj/src/a.tsx', 'src/a.tsx'],
  ['/Users/me/code/src/proj/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/code/src/proj/lib/x.ts', 'src/proj/lib/x.ts'],
  ['/home/me/src/app/app/page.tsx', 'app/page.tsx'],
  ['/home/me/projects/app/src/App.tsx', 'src/App.tsx'],
  ['/home/me/projects/app/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/proj/node_modules/lib/src/index.js', 'src/index.js'],
  ['/Users/me/proj/node_modules/@scope/pkg/dist/app/x.js', 'app/x.js'],
  ['app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/Users/me/remix/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/Users/me/shop/app/views/home/index.html.erb', 'app/views/home/index.html.erb'],
  ['/Users/me/shop/app/javascript/controllers/x.js', 'app/javascript/controllers/x.js'],
  ['/app/app/views/home/index.html.erb', 'app/views/home/index.html.erb'],
  ['/@fs/Users/me/proj/src/App.tsx', 'src/App.tsx'],
  ['/src/App.tsx', 'src/App.tsx'],
  ['src/App.tsx?t=123', 'src/App.tsx'],
  ['/Users/me/proj/src/App.vue?vue&type=template', 'src/App.vue'],
  ['D:/a/proj/src/x.ts', 'src/x.ts'],
  ['/Users/me/go/src/github.com/org/repo/web/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/go/src/myrepo/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/go/src/github.com/org/repo/app/page.tsx', 'app/page.tsx'],
  ['/workspace/app/src/x.tsx', 'src/x.tsx'],
  ['/workspaces/proj/src/x.tsx', 'src/x.tsx'],
  ['/var/www/html/js/app.js', 'js/app.js'],
  ['/var/www/app/public/index.php', 'public/index.php'],
  ['/srv/app/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/Documents/app/src/App.tsx', 'src/App.tsx'],
  ['/Users/me/Desktop/myapp/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/proj/app.tsx', '/Users/me/proj/app.tsx'],
  ['/Users/me/proj/apps/app/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/proj/packages/app/app/page.tsx', 'app/page.tsx'],
  ['/opt/build/repo/src/x.tsx', 'src/x.tsx'],
  ['/usr/src/app/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/src/lib/x.ts', 'src/lib/x.ts'],
  ['/Users/me/dev/src/myproj/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/dev/src/lib/x.ts', 'src/lib/x.ts'],
  ['/Users/me/srcs/proj/src/x.tsx', 'src/x.tsx'],
  ['/home/runner/work/repo/repo/src/x.tsx', 'src/x.tsx'],
  ['/Users/me/proj/pages/app/index.tsx', 'app/index.tsx'],
  ['/Users/me/proj/components/app/X.tsx', 'app/X.tsx'],
  ['/Users/me/app/components/X.tsx', 'components/X.tsx'],
  ['/Users/me/apps/x/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/proj/src/app.tsx', 'src/app.tsx'],
  ['/Users/me/proj/lib/src.ts', '/Users/me/proj/lib/src.ts'],
  ['/Users/me/proj/static/src/x.js', 'src/x.js'],
  ['/Users/me/proj/public/src/x.js', 'src/x.js'],
  ['/Users/me/proj/.next/server/app/page.js', 'app/page.js'],
  // A framework app/ directly under a listed parent keeps its app/.
  ['/code/app/page.tsx', 'app/page.tsx'],
  ['/code/app/(shop)/cart/page.tsx', 'app/(shop)/cart/page.tsx'],
  ['/code/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/code/app/views/x.erb', 'app/views/x.erb'],
  ['/usr/app/page.tsx', 'app/page.tsx'],
  ['/data/app/layout.tsx', 'app/layout.tsx'],
  ['/home/app/page.tsx', 'app/page.tsx'],
  ['/root/app/page.tsx', 'app/page.tsx'],
  ['/srv/app/page.tsx', 'app/page.tsx'],
  ['/opt/app/page.tsx', 'app/page.tsx'],
  ['/var/www/app/page.tsx', 'app/page.tsx'],
  ['/workspaces/app/page.tsx', 'app/page.tsx'],
  ['/workspaces/app/[id]/page.tsx', 'app/[id]/page.tsx'],
  ['/Users/me/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/app/routes/_index.tsx', 'app/routes/_index.tsx'],
  ['/Users/me/Desktop/app/page.tsx', 'app/page.tsx'],
  ['/Users/me/Desktop/app/@modal/page.tsx', 'app/@modal/page.tsx'],
  ['/home/me/app/models/user.rb.tsx', 'app/models/user.rb.tsx'],
  ['/root/app/controllers/x.tsx', 'app/controllers/x.tsx'],
  ['/Users/me/app/javascript/x.jsx', 'app/javascript/x.jsx'],
  ['/Users/me/app/helpers/x.tsx', 'app/helpers/x.tsx'],
  ['/code/app/not-found.tsx', 'app/not-found.tsx'],
  ['/code/app/api/x.ts', 'app/api/x.ts'],
];

for (const [input, expected] of [...differsFromMain, ...unchangedFromMain]) {
  test(`normalizeSourcePath(${JSON.stringify(input)})`, () => {
    assert.strictEqual(normalizeSourcePath(input), expected);
  });
}
