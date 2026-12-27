export interface PlayerMountProps {
  barComponent: string;
  playerComponent: string;
}

export interface Subscription {
  remove(): void;
}

export type PlayerStateHandler = (e: { state: 'hidden' | 'closed' | 'open' }) => void;
