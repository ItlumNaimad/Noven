import type { Component } from 'solid-js';

export const App: Component = () => {
  return (
    <main
      style={{
        display: 'flex',
        'flex-direction': 'column',
        'align-items': 'center',
        'justify-content': 'center',
        width: '100%',
        height: '100%',
        'background-color': '#0b0b0e',
        color: '#e4e4e7',
        gap: '12px',
      }}
    >
      <div
        style={{
          padding: '20px 28px',
          'background-color': '#141418',
          border: '1px solid #292933',
          'border-radius': '6px',
          'text-align': 'center',
        }}
      >
        <h1 style={{ margin: '0 0 6px 0', 'font-size': '18px', 'font-weight': '600' }}>
          Noven Photo
        </h1>
        <p
          style={{
            margin: 0,
            'font-size': '12px',
            color: '#a1a1aa',
            'font-family': '"JetBrains Mono", monospace',
          }}
        >
          v0.1.0 · app.noven.photo · Wave 0 Scaffold
        </p>
      </div>
    </main>
  );
};

export default App;
