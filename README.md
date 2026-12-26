# g3rry.com

Gerry Zhao 的个人网站：首页是一座用 WebGL2 画的雪山，七个营地通向摄影画廊、Phantom 光点实验、照片工具（tools.g3rry.com）、学习笔记（notes.g3rry.com）、g3mail 和留言板。两个子域名各有自己的仓库，这里只放入口。

- 网站：[g3rry.com](https://g3rry.com/)，摄影：[g3rry.com/photos/](https://g3rry.com/photos/)，实验：[g3rry.com/phantom/](https://g3rry.com/phantom/)，留言板：[g3rry.com/guestbook/](https://g3rry.com/guestbook/)
- 维护与发布：[维护手册](docs/maintenance.md)，留言板：[留言板手册](docs/guestbook.md)

原生 HTML、CSS 和 JavaScript，浏览器端没有框架；留言页只额外加载 Cloudflare Turnstile。Node.js 负责生成页面、处理照片和检查产物；GitHub Pages 只发布构建出的 `dist/`，前面由 Cloudflare 代理。留言板后端是 `guestbook/` 里的两个 Cloudflare Worker 和一个 D1 数据库。

## 本地运行

需要 Node.js 24。首次获取仓库或锁文件更新后运行一次 `npm ci`，之后：

```powershell
npm run dev      # 构建、检查并在 http://127.0.0.1:4173/ 预览，改动后自动重建
npm run verify   # 发布前：构建 + 产物检查 + 照片工具测试
```

PowerShell 若拦截 `npm.ps1`，改用 `npm.cmd`。

## 雪山壁纸

把首页的雪山打包成 Wallpaper Engine 的 web 壁纸（保留各营地的镜头、实时天气和本机时间）：

```powershell
npm run wallpaper                        # 输出到 wallpaper/，给 Wallpaper Engine 编辑器导入用
npm run wallpaper -- "<Wallpaper Engine>/projects/myprojects/<项目名>"   # 更新编辑器建好的项目：文件、设置项和发布表单
```

第一次：在 Wallpaper Engine 的壁纸编辑器里把 `wallpaper/index.html` 拖到「创建壁纸」，关掉编辑器，再对它建好的项目文件夹运行第二条命令。上传创意工坊只能在编辑器里点「创意工坊 → 在创意工坊上分享壁纸」，不要用脚本、steamcmd 或 Steam API，否则会封 Steam 账号；预览图用 `src/wallpaper/preview.gif`（动图，不超过 1 MB；静态的旧图是 `preview.jpg`）。发布以后，设置项的名字不能改也不能删。

设置项和中英文文字在 `src/wallpaper/project.mjs`，行为在 `src/wallpaper/host.js`；页面脚本仍是 `src/mountain/`，两边共用一份。

## 管理照片

```powershell
npm run photos -- list
npm run photos -- add "C:/Pictures/evening.jpg" --alt "按真实画面写的描述" --dry-run
npm run photos -- add "C:/Pictures/evening.jpg" --alt "按真实画面写的描述" --featured
npm run photos -- move p16 --before p03
npm run photos -- feature p16 true
npm run photos -- alt p16 "新的描述"
```

`add` 把照片转成网页母版（长边不超过 3200px、按 EXIF 方向转正、去掉全部元数据）存进 `Photo/`。仓库是公开的，相机原片请留在自己的素材库。

## 文件位置

| 路径 | 用途 |
| --- | --- |
| `content/site.json` | 站点信息、粒子图案、摄影页和留言板文案、旧首页文案 |
| `content/photos.json` | 照片顺序、描述、是否精选 |
| `content/mountain.json` | 首页（雪山）的文案和营地 |
| `content/eras.json` | `/eras/` 其他年代：各年份的名称、一句话和建造说明 |
| `content/strata.json`、`content/strata/` | `/strata/` 解谜的枢纽页文案和谜面数据（由私有生成器写出，不要手改；答案不在仓库里） |
| `src/` | 页面模板、样式、粒子动画、画廊交互和留言页；`src/mountain/` 是首页雪山，`src/eras/` 是其他年代的脚本和样式，`src/strata/` 是解谜枢纽页，`src/index.html` 是收在 `/legacy/` 的旧首页，`src/phantom/` 是实验页和每张照片的页面，`src/veil.js` 是页面之间的黑场转场，`src/wallpaper/` 是雪山壁纸的设置和外壳 |
| `Photo/` | 照片网页母版 |
| `image/` | 粒子图案素材 |
| `scripts/` | 构建、检查、预览和照片工具；`scripts/eras/` 生成各年代的页面和图片，`scripts/strata/` 生成解谜枢纽页 |
| `guestbook/` | 留言板的两个 Worker、数据库结构和测试 |
| `hunt/` | 解谜和访客计数器的 Worker（答案校验、重定向链、拨号、旗、护林员回信）、数据库结构和测试 |
| `.github/workflows/pages.yml` | PR 检查与 `main` 发布 |
| `.github/workflows/guestbook.yml` | 留言板 Worker 测试 |
| `.github/workflows/hunt.yml` | 解谜 Worker 测试 |
