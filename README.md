# hongguo-web-desktop

> **非官方项目** ｜ 红果短剧网页版的 Windows 桌面壳（Electron 封装）
>
> 本项目与字节跳动 / 红果短剧官方**没有任何关系**，也不代表官方立场。
> 「红果」「红果短剧」等名称与商标归其权利人所有。本项目**不包含**任何官方 logo、图标或视频内容；
> 运行时的全部页面、视频、广告与登录均由官方网页版 <https://hongguoduanju.com/> 提供。

把红果短剧**官方网页版**（<https://hongguoduanju.com/>）包装成一个独立桌面窗口：
不用开浏览器标签页，带快捷键、窗口置顶、手机竖屏模式、托盘图标。

它只是一个"桌面外壳"：不破解、不下载、不代理、不屏蔽广告、不绕过登录或付费——内容全部来自官网页面本身。

## 功能

- 独立窗口 + 任务栏图标；窗口大小/位置自动记住；关闭后再打开**回到上次看的页面**
- 站内链接在应用内打开，站外链接（用户协议、应用商店等）交给系统默认浏览器
- 登录状态持久保存（官网支持的手机验证码登录 / 红果 App、抖音 App 扫码登录）
- 键盘快捷键、鼠标侧键后退前进、右键菜单、托盘图标
- 断网自动重试（2 次后提示按 F5）
- `window.close()` 防护：官网的"唤起 App"类脚本如果调用 `window.close()`（在 Electron 里真的会把整个窗口关掉），会被拦截成空操作

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `F11` | 全屏 / 退出全屏 |
| `F5` / `Ctrl+R` | 刷新 |
| `Ctrl+Shift+R` | 强制刷新（忽略缓存） |
| `Alt+←` / `Alt+→`、鼠标侧键 | 后退 / 前进 |
| `Ctrl+Shift+M` | 手机竖屏模式（430×880 窄窗，再按一次切回） |
| `Ctrl+Shift+T` | 窗口置顶 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 放大 / 缩小 / 恢复 100% |
| `F12` / `Ctrl+Shift+I` | 开发者工具 |

- 右键菜单：撤销/剪切/复制/粘贴/全选、复制链接地址、在浏览器中打开、后退/前进、刷新、全屏
- 托盘：显示窗口、切换窗口置顶、退出

## 运行 / 构建

需要 Node.js 20+。

```bash
npm install
npm start          # 直接运行（electron .）
npm run package    # 打包 Windows 便携版到 dist/
```

国内网络下载 Electron 二进制慢或失败时，用国内镜像：

```bash
# Git Bash / Linux / macOS
ELECTRON_MIRROR=https://registry.npmmirror.com/-/binary/electron/ npm install

# PowerShell
$env:ELECTRON_MIRROR="https://registry.npmmirror.com/-/binary/electron/"; npm install
```

`npm run package` 用的也是同一套 Electron 下载，需要时同样带上 `ELECTRON_MIRROR`。
（Windows 上如果打包最后一步报 `EPERM: operation not permitted, rename ...`，重试一次；构建好的临时目录在 `%TEMP%\electron-packager\`，可直接挪到 `dist/`。）

GitHub Actions 的工作流模板在 [`ci/build.yml`](ci/build.yml)（手动触发构建 Windows 包）。要启用它，把它复制为 `.github/workflows/build.yml` 并提交——在 GitHub 网页上直接新建这个文件最省事（用 CLI/API 推送 `.github/workflows/` 需要 token 带 `workflow` 权限：`gh auth refresh -h github.com -s workflow`）。启用后在仓库页 Actions → Build Windows portable app → Run workflow，构建产物会作为 artifact 供下载。

## 数据与卸载

- 用户数据目录：`%APPDATA%\hongguo-web-desktop`（登录 Cookie、窗口状态、上次页面）
- 卸载：删除程序文件夹 + 上述数据目录即可

## 自定义

- 起始地址、应用内允许打开的域名：`main.js` 顶部 `HOME_URL` / `IN_APP_SUFFIXES`
- 窗口标题 / 托盘名：`APP_NAME`
- 图标：`icon.ico`（由 `assets/icon.svg` 光栅化生成）

调试环境变量（一般用不到）：

| 变量 | 作用 |
| --- | --- |
| `HG_DEBUG=1` | 主进程日志（窗口尺寸/全屏/关闭事件） |
| `HG_TEST_HIDDEN=1` | 自检模式：不显示窗口、不建托盘（配合 CDP 自动化测试） |
| `HG_SELFTEST=1` | 启动约 5 秒后自动跑一遍快捷键处理逻辑自检并打日志 |

## 图标与品牌声明

- 项目自带的 `icon.ico` / `icon-256.png` / `assets/icon.svg` 是**本项目自制**的通用图标（紫色圆角方块 + 播放三角），与官方标志无关，可随 MIT 许可证一并使用。
- **请不要**把红果短剧的官方 logo、商标、宣传图等官方素材放进你的 fork 或发布物里（包括作为应用图标或项目名），那属于权利人的商标/作品，未经许可使用有被投诉下架的风险。如果想在本地自用官方图标，请自行处理且不要随项目分发。

## License

[MIT](./LICENSE)
