import React from 'react';
import { scanA11y } from './lib/a11yScan.js';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import MiniView from './components/MiniView.jsx';
import './styles.css';
import BRAND from './brand.js';
import { useStore } from './store.js';
import { getPlatform } from './platform/index.js';

// 界面自检（SMOKE_SCRIPT）专用：让测试脚本能直接读写状态，正常运行时不暴露
if (getPlatform() && getPlatform().smoke) {
  window.__msStore = useStore;
  window.__msA11yScan = scanA11y; // Q59：界面自检里的自动无障碍扫描
}

// 2.6.1：同一个页面，?mode=mini 时渲染迷你窗
const isMini = new URLSearchParams(window.location.search).get('mode') === 'mini';
document.title = isMini ? BRAND.name + ' 迷你窗' : BRAND.name;

ReactDOM.createRoot(document.getElementById('root')).render(isMini ? <MiniView /> : <App />);
