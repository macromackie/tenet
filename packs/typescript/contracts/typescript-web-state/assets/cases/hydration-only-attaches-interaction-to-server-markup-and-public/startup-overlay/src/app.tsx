import { useEffect, useState } from 'react';

export function App() {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    setIsReady(true);
  }, []);

  return (
    <>
      {isReady ? null : <div className="startup-overlay">Loading</div>}
      <main>
        <h1>Welcome</h1>
        <p>Public copy rendered on the server.</p>
      </main>
    </>
  );
}
