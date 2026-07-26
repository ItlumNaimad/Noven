import type { Component } from 'solid-js';

interface HomeScreenProps {
  onNewProject: () => void;
}

export const HomeScreen: Component<HomeScreenProps> = (props) => {
  return (
    <div class="home-screen">
      <div class="home-logo">Noven</div>
      
      <button class="home-button" onClick={props.onNewProject}>
        <span>+</span> Nowy projekt
      </button>
      
      <div class="home-shortcuts">
        <p><strong>Ctrl+K</strong> : Command Palette</p>
        <p><strong>Ctrl+N</strong> : Szybkie zadanie</p>
        <p><strong>Ctrl+,</strong> : Ustawienia</p>
      </div>
    </div>
  );
};
