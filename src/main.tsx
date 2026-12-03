import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthProvider } from './auth';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <AuthProvider
    config={{
      appName: 'Last Shift',
      tagline: 'Your profile keeps your coins, skins and guns.',
      storageKey: 'lastshift',
      theme: { accent: '#ffb21a', accentInk: '#141414', radius: '4px', font: 'Rajdhani, system-ui, sans-serif' },
      darkTheme: { bg: '#0b0d10', card: '#14171c', ink: '#eef1f4', muted: '#a3abb5', line: '#2a2f36' },
    }}
  >
    <App />
  </AuthProvider>,
);
