import { Suspense, lazy } from 'react';

const ChatWidget = lazy(() => import('./chat-widget'));

export function App() {
  return (
    <>
      <main>
        <h1>Welcome</h1>
        <p>Public copy rendered on the server.</p>
      </main>
      <Suspense fallback={null}>
        <ChatWidget />
      </Suspense>
    </>
  );
}
