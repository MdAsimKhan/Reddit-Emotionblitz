export type InitResponse = {
  type: "init";
  postId: string;
  count: number;
  username: string;
};

export type IncrementResponse = {
  type: "increment";
  postId: string;
  count: number;
};

export type DecrementResponse = {
  type: "decrement";
  postId: string;
  count: number;
};

// Game-related types
export type RedditPost = {
  id: string;
  title: string;
  content: string;
  type: 'text' | 'image' | 'video';
  url?: string;
  subreddit: string;
  author: string;
  upvotes: number;
  created_utc: number;
};

export type GameContent = {
  id: string;
  post: RedditPost;
  timer: number; // seconds
  reactions: string[]; // emoji reactions
};

export type GameState = {
  currentContent: GameContent | null;
  score: number;
  totalReactions: number;
  correctReactions: number;
  gameActive: boolean;
  round: number;
  maxRounds: number;
  gameEnded: boolean;
};

export type ReactionResponse = {
  type: "reaction";
  score: number;
  reaction: string;
  timeRemaining: number;
  correct: boolean;
  gameEnded: boolean;
  finalScore?: number;
  accuracy?: number;
};

export type NextContentResponse = {
  type: "next_content";
  content: GameContent;
  gameState: GameState;
};

export type GameEndResponse = {
  type: "game_end";
  finalScore: number;
  totalReactions: number;
  correctReactions: number;
  accuracy: number;
  rounds: number;
};
