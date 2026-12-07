import '@fontsource-variable/inter/index.css';import '@fontsource/barlow-condensed/latin-600.css';import '@fontsource/barlow-condensed/latin-700.css';
import React from 'react';import{createRoot}from'react-dom/client';import App from './App.tsx';import './styles.css';import './member.css';import './login.css';import './dashboard.css';import './training.css';
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
