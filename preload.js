'use strict';

// 站点脚本（“唤起 App”/SEO 推广脚本）可能调用 window.close()。
// 普通浏览器会拦截这种关闭，但 Electron 允许页面关闭整个窗口 —— 因此在页面主世界
// 把 window.close 覆盖为无害函数（被调用时仅在控制台留一条记录）。
const { webFrame } = require('electron');

try {
  webFrame.executeJavaScript(`(() => {
    try {
      Object.defineProperty(window, 'close', {
        configurable: false,
        writable: false,
        value: function () {
          console.log('[web-desktop] blocked window.close()');
        },
      });
    } catch (e) { /* 已被定义过就算了 */ }
  })();`);
} catch (e) { /* 失败也不影响主功能 */ }
