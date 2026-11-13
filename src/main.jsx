import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import MiniView from './components/MiniView.jsx';
import './styles.css';
import BRAND from './brand.js';

// 2.6.1：同一个页面，?mode=mini 时渲染迷你窗
const isMini = new URLSearchParams(window.location.search).get('mode') === 'mini';
document.title = isMini ? BRAND.name + ' 迷你窗' : BRAND.name;

ReactDOM.createRoot(document.getElementById('root')).render(isMini ? <MiniView /> : <App />);
