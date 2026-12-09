// Isla del demonio (static/demon/island.js): se carga antes que React.
interface Window {
  DemonIsland?: {
    set: (state: string, text?: string) => void;
    ask: (commands: string[]) => Promise<boolean>;
    setLevel: (v: number) => void;
  };
}
