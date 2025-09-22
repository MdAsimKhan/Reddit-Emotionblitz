import express from 'express';
import { InitResponse, IncrementResponse, DecrementResponse, RedditPost, GameContent, GameState, ReactionResponse, NextContentResponse, GameEndResponse } from '../shared/types/api';
import { redis, reddit, createServer, context, getServerPort } from '@devvit/web/server';
import { createPost } from './core/post';

const app = express();

// Middleware for JSON body parsing
app.use(express.json());
// Middleware for URL-encoded body parsing
app.use(express.urlencoded({ extended: true }));
// Middleware for plain text body parsing
app.use(express.text());

const router = express.Router();

router.get<{ postId: string }, InitResponse | { status: string; message: string }>(
  '/api/init',
  async (_req, res): Promise<void> => {
    const { postId } = context;

    if (!postId) {
      console.error('API Init Error: postId not found in devvit context');
      res.status(400).json({
        status: 'error',
        message: 'postId is required but missing from context',
      });
      return;
    }

    try {
      const [count, username] = await Promise.all([
        redis.get('count'),
        reddit.getCurrentUsername(),
      ]);

      res.json({
        type: 'init',
        postId: postId,
        count: count ? parseInt(count) : 0,
        username: username ?? 'anonymous',
      });
    } catch (error) {
      console.error(`API Init Error for post ${postId}:`, error);
      let errorMessage = 'Unknown error during initialization';
      if (error instanceof Error) {
        errorMessage = `Initialization failed: ${error.message}`;
      }
      res.status(400).json({ status: 'error', message: errorMessage });
    }
  }
);

router.post<{ postId: string }, IncrementResponse | { status: string; message: string }, unknown>(
  '/api/increment',
  async (_req, res): Promise<void> => {
    const { postId } = context;
    if (!postId) {
      res.status(400).json({
        status: 'error',
        message: 'postId is required',
      });
      return;
    }

    res.json({
      count: await redis.incrBy('count', 1),
      postId,
      type: 'increment',
    });
  }
);

router.post<{ postId: string }, DecrementResponse | { status: string; message: string }, unknown>(
  '/api/decrement',
  async (_req, res): Promise<void> => {
    const { postId } = context;
    if (!postId) {
      res.status(400).json({
        status: 'error',
        message: 'postId is required',
      });
      return;
    }

    res.json({
      count: await redis.incrBy('count', -1),
      postId,
      type: 'decrement',
    });
  }
);

router.post('/internal/on-app-install', async (_req, res): Promise<void> => {
  try {
    const post = await createPost();

    res.json({
      status: 'success',
      message: `Post created in subreddit ${context.subredditName} with id ${post.id}`,
    });
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    res.status(400).json({
      status: 'error',
      message: 'Failed to create post',
    });
  }
});

router.post('/internal/menu/post-create', async (_req, res): Promise<void> => {
  try {
    const post = await createPost();

    res.json({
      navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
    });
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    res.status(400).json({
      status: 'error',
      message: 'Failed to create post',
    });
  }
});

// Game API endpoints
router.get('/api/game/start', async (_req, res): Promise<void> => {
  try {
    const content = await getRandomRedditContent();
    
    const newGameState: GameState = {
      currentContent: content,
      score: 0,
      totalReactions: 0,
      correctReactions: 0,
      gameActive: true,
      round: 1,
      maxRounds: 10, // Game ends after 10 rounds
      gameEnded: false
    };
    
    await redis.set('gameState', JSON.stringify(newGameState));
    
    res.json({
      type: 'next_content',
      content: content,
      gameState: newGameState
    } as NextContentResponse);
  } catch (error) {
    console.error('Error starting game:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to start game'
    });
  }
});

router.get('/api/game/content', async (_req, res): Promise<void> => {
  try {
    const gameState = await getGameState();
    
    if (!gameState || gameState.gameEnded) {
      res.status(400).json({
        status: 'error',
        message: 'No active game'
      });
      return;
    }
    
    const content = await getRandomRedditContent();
    gameState.currentContent = content;
    gameState.round++;
    
    // Check if game should end
    if (gameState.round > gameState.maxRounds) {
      gameState.gameActive = false;
      gameState.gameEnded = true;
      await redis.set('gameState', JSON.stringify(gameState));
      
      res.json({
        type: 'game_end',
        finalScore: gameState.score,
        totalReactions: gameState.totalReactions,
        correctReactions: gameState.correctReactions,
        accuracy: gameState.totalReactions > 0 ? Math.round((gameState.correctReactions / gameState.totalReactions) * 100) : 0,
        rounds: gameState.round - 1
      } as GameEndResponse);
      return;
    }
    
    await redis.set('gameState', JSON.stringify(gameState));
    
    res.json({
      type: 'next_content',
      content: content,
      gameState: gameState
    } as NextContentResponse);
  } catch (error) {
    console.error('Error getting content:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to get content'
    });
  }
});

router.post('/api/game/react', async (req, res): Promise<void> => {
  try {
    const { reaction, timeRemaining } = req.body;
    const gameState = await getGameState();
    
    if (!gameState || !gameState.currentContent || gameState.gameEnded) {
      res.status(400).json({
        status: 'error',
        message: 'No active game'
      });
      return;
    }
    
    // Only count reactions once per round
    if (!gameState.currentContent.reactions.includes(reaction)) {
      res.json({
        type: 'reaction',
        score: gameState.score,
        reaction: reaction,
        timeRemaining: timeRemaining,
        correct: false,
        gameEnded: false
      } as ReactionResponse);
      return;
    }
    
    const isCorrect = true; // All reactions are "correct" - it's about speed
    const timeBonus = Math.max(0, timeRemaining * 10); // 10 points per second remaining
    const reactionScore = 100 + timeBonus;
    
    gameState.score += reactionScore;
    gameState.totalReactions++;
    gameState.correctReactions++;
    
    // Mark this reaction as used for this round
    const reactionIndex = gameState.currentContent.reactions.indexOf(reaction);
    if (reactionIndex !== -1) {
      gameState.currentContent.reactions.splice(reactionIndex, 1);
    }
    
    await redis.set('gameState', JSON.stringify(gameState));
    
    res.json({
      type: 'reaction',
      score: gameState.score,
      reaction: reaction,
      timeRemaining: timeRemaining,
      correct: isCorrect,
      gameEnded: false
    } as ReactionResponse);
  } catch (error) {
    console.error('Error processing reaction:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to process reaction'
    });
  }
});

router.get('/api/game/state', async (_req, res): Promise<void> => {
  try {
    const gameState = await getGameState();
    res.json(gameState || {
      currentContent: null,
      score: 0,
      totalReactions: 0,
      correctReactions: 0,
      gameActive: false,
      round: 0,
      maxRounds: 10,
      gameEnded: false
    });
  } catch (error) {
    console.error('Error getting game state:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to get game state'
    });
  }
});

// Helper functions
async function getGameState(): Promise<GameState | null> {
  try {
    const stateStr = await redis.get('gameState');
    return stateStr ? JSON.parse(stateStr) : null;
  } catch (error) {
    console.error('Error getting game state:', error);
    return null;
  }
}

async function getRandomRedditContent(): Promise<GameContent> {
  try {
    // Try to fetch real Reddit content first
    const redditContent = await fetchRealRedditContent();
    if (redditContent) {
      return redditContent;
    }
  } catch (error) {
    console.error('Error fetching real Reddit content, falling back to mock:', error);
  }
  
  // Fallback to mock content if real API fails
  return getMockRedditContent();
}

async function fetchRealRedditContent(): Promise<GameContent | null> {
  try {
    // Using a free Reddit meme API - only fetch image memes
    const response = await fetch('https://meme-api.com/gimme/20', {
      headers: {
        'User-Agent': 'EmotionBlitz/1.0.0'
      }
    });
    
    if (!response.ok) {
      throw new Error(`API responded with status: ${response.status}`);
    }
    
    const data = await response.json();
    
    if (!data.memes || data.memes.length === 0) {
      throw new Error('No memes returned from API');
    }
    
    // Filter for image memes only
    const imageMemes = data.memes.filter((meme: any) => {
      const url = meme.url || '';
      return url.includes('.jpg') || 
             url.includes('.jpeg') || 
             url.includes('.png') || 
             url.includes('.gif') ||
             url.includes('i.redd.it') ||
             url.includes('i.imgur.com');
    });
    
    if (imageMemes.length === 0) {
      throw new Error('No image memes found');
    }
    
    // Pick a random image meme
    const randomMeme = imageMemes[Math.floor(Math.random() * imageMemes.length)];
    
    const post: RedditPost = {
      id: randomMeme.postLink.split('/').pop() || `reddit_${Date.now()}`,
      title: randomMeme.title,
      content: randomMeme.title, // Use title as content for memes
      type: 'image',
      url: randomMeme.url,
      subreddit: randomMeme.subreddit,
      author: randomMeme.author,
      upvotes: randomMeme.ups || 0,
      created_utc: Date.now() / 1000
    };
    
    const reactions = ['😂', '😡', '😢', '🤯', '❤️'];
    const timer = 5; // 5 seconds default
    
    return {
      id: `content_${Date.now()}`,
      post: post,
      timer: timer,
      reactions: reactions
    };
    
  } catch (error) {
    console.error('Error fetching real Reddit content:', error);
    return null;
  }
}

function getMockRedditContent(): GameContent {
  // Only image memes in mock content too
  const mockPosts: RedditPost[] = [
    {
      id: '1',
      title: 'This cat is plotting something',
      content: 'Look at those eyes...',
      type: 'image',
      url: 'https://example.com/cat.jpg',
      subreddit: 'aww',
      author: 'user2',
      upvotes: 2500,
      created_utc: Date.now() / 1000
    },
    {
      id: '2',
      title: 'Puppy\'s first snow day',
      content: 'He\'s never seen snow before and is absolutely mesmerized!',
      type: 'image',
      url: 'https://example.com/puppy-snow.jpg',
      subreddit: 'aww',
      author: 'user5',
      upvotes: 8500,
      created_utc: Date.now() / 1000
    },
    {
      id: '3',
      title: 'This sunset looks like a painting',
      content: 'Nature never fails to amaze me with its beauty.',
      type: 'image',
      url: 'https://example.com/sunset.jpg',
      subreddit: 'pics',
      author: 'user8',
      upvotes: 15000,
      created_utc: Date.now() / 1000
    },
    {
      id: '4',
      title: 'Monday morning mood',
      content: 'When you realize it\'s Monday again...',
      type: 'image',
      url: 'https://example.com/monday-meme.jpg',
      subreddit: 'memes',
      author: 'user1',
      upvotes: 1500,
      created_utc: Date.now() / 1000
    },
    {
      id: '5',
      title: 'Math problem solved',
      content: 'When you finally understand the equation...',
      type: 'image',
      url: 'https://example.com/math-meme.jpg',
      subreddit: 'memes',
      author: 'user7',
      upvotes: 2800,
      created_utc: Date.now() / 1000
    }
  ];
  
  const randomPost = mockPosts[Math.floor(Math.random() * mockPosts.length)];
  const reactions = ['😂', '😡', '😢', '🤯', '❤️'];
  const timer = 5; // 5 seconds default
  
  return {
    id: `content_${Date.now()}`,
    post: randomPost,
    timer: timer,
    reactions: reactions
  };
}

app.use(router);

const server = createServer(app);
server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());
