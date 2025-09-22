import { GameContent, GameState, ReactionResponse, NextContentResponse, GameEndResponse } from '../shared/types/api';

// Game state
let gameState: GameState = {
  currentContent: null,
  score: 0,
  totalReactions: 0,
  correctReactions: 0,
  gameActive: false,
  round: 0,
  maxRounds: 10,
  gameEnded: false
};

let timerInterval: NodeJS.Timeout | null = null;
let currentTimeRemaining = 0;

// DOM elements
const welcomeScreen = document.getElementById('welcome-screen') as HTMLDivElement;
const gameScreen = document.getElementById('game-screen') as HTMLDivElement;
const startButton = document.getElementById('start-button') as HTMLButtonElement;
const scoreElement = document.getElementById('score') as HTMLSpanElement;
const timerElement = document.getElementById('timer') as HTMLSpanElement;
const accuracyElement = document.getElementById('accuracy') as HTMLSpanElement;
const totalReactionsElement = document.getElementById('total-reactions') as HTMLSpanElement;
const correctReactionsElement = document.getElementById('correct-reactions') as HTMLSpanElement;
const roundElement = document.getElementById('round') as HTMLSpanElement;
const contentTitle = document.getElementById('content-title') as HTMLDivElement;
const contentBody = document.getElementById('content-body') as HTMLDivElement;
const subredditElement = document.getElementById('subreddit') as HTMLSpanElement;
const upvotesElement = document.getElementById('upvotes') as HTMLSpanElement;
const reactionsContainer = document.getElementById('reactions-container') as HTMLDivElement;

// Event listeners
startButton.addEventListener('click', startGame);

// Game functions
async function startGame(): Promise<void> {
  try {
    const response = await fetch('/api/game/start');
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    const data = await response.json() as NextContentResponse;
    gameState = data.gameState;
    
    showGameScreen();
    displayContent(data.content);
    startTimer(data.content.timer);
  } catch (error) {
    console.error('Error starting game:', error);
    alert('Failed to start game. Please try again.');
  }
}

function showGameScreen(): void {
  welcomeScreen.style.display = 'none';
  gameScreen.style.display = 'flex';
  gameState.gameActive = true;
}

function displayContent(content: GameContent): void {
  contentTitle.textContent = content.post.title;
  contentBody.textContent = content.post.content;
  subredditElement.textContent = `r/${content.post.subreddit}`;
  upvotesElement.textContent = `⬆ ${content.post.upvotes.toLocaleString()}`;
  
  // Clear previous reactions
  reactionsContainer.innerHTML = '';
  
  // Create reaction buttons
  content.reactions.forEach(reaction => {
    const button = document.createElement('button');
    button.className = 'reaction-button';
    button.textContent = reaction;
    button.addEventListener('click', () => handleReaction(reaction));
    reactionsContainer.appendChild(button);
  });
  
  updateUI();
}

function startTimer(seconds: number): void {
  currentTimeRemaining = seconds;
  updateTimerDisplay();
  
  timerInterval = setInterval(() => {
    currentTimeRemaining--;
    updateTimerDisplay();
    
    if (currentTimeRemaining <= 0) {
      handleTimeout();
    }
  }, 1000);
}

function updateTimerDisplay(): void {
  timerElement.textContent = currentTimeRemaining.toString();
  
  // Change color based on time remaining
  if (currentTimeRemaining <= 3) {
    timerElement.style.color = '#ff6b6b';
    timerElement.style.animation = 'pulse 0.5s infinite';
  } else if (currentTimeRemaining <= 5) {
    timerElement.style.color = '#ffa726';
    timerElement.style.animation = 'pulse 1s infinite';
  } else {
    timerElement.style.color = '#4ecdc4';
    timerElement.style.animation = 'none';
  }
}

async function handleReaction(reaction: string): Promise<void> {
  if (!gameState.gameActive || !gameState.currentContent || gameState.gameEnded) return;
  
  // Clear timer
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  try {
    const response = await fetch('/api/game/react', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reaction: reaction,
        timeRemaining: currentTimeRemaining
      })
    });
    
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    const data = await response.json() as ReactionResponse;
    
    // Update game state from server response
    gameState.score = data.score;
    gameState.totalReactions = data.gameEnded ? gameState.totalReactions : gameState.totalReactions + 1;
    if (data.correct) {
      gameState.correctReactions = data.gameEnded ? gameState.correctReactions : gameState.correctReactions + 1;
    }
    
    // Visual feedback
    showReactionFeedback(reaction, data.correct);
    
    // Wait a moment then load next content or end game
    setTimeout(() => {
      if (data.gameEnded) {
        endGame();
      } else {
        loadNextContent();
      }
    }, 1500);
    
  } catch (error) {
    console.error('Error processing reaction:', error);
    loadNextContent();
  }
}

function showReactionFeedback(reaction: string, correct: boolean): void {
  const buttons = document.querySelectorAll('.reaction-button');
  buttons.forEach(button => {
    if (button.textContent === reaction) {
      button.classList.add(correct ? 'correct' : 'incorrect');
    }
    button.style.pointerEvents = 'none'; // Disable further clicks
  });
}

async function handleTimeout(): Promise<void> {
  if (!gameState.gameActive || gameState.gameEnded) return;
  
  // Clear timer
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  // Show timeout feedback
  const buttons = document.querySelectorAll('.reaction-button');
  buttons.forEach(button => {
    button.classList.add('incorrect');
    button.style.pointerEvents = 'none';
  });
  
  // Wait a moment then load next content
  setTimeout(() => {
    loadNextContent();
  }, 1500);
}

async function loadNextContent(): Promise<void> {
  try {
    const response = await fetch('/api/game/content');
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    const data = await response.json();
    
    // Check if it's a game end response
    if (data.type === 'game_end') {
      const gameEndData = data as GameEndResponse;
      endGameWithResults(gameEndData);
      return;
    }
    
    const nextContentData = data as NextContentResponse;
    gameState = nextContentData.gameState;
    
    displayContent(nextContentData.content);
    startTimer(nextContentData.content.timer);
  } catch (error) {
    console.error('Error loading next content:', error);
    // Fallback: show welcome screen
    showWelcomeScreen();
  }
}

function endGame(): void {
  gameState.gameActive = false;
  gameState.gameEnded = true;
  
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  // Show game over screen
  showGameOverScreen();
}

function endGameWithResults(results: GameEndResponse): void {
  gameState.gameActive = false;
  gameState.gameEnded = true;
  gameState.score = results.finalScore;
  gameState.totalReactions = results.totalReactions;
  gameState.correctReactions = results.correctReactions;
  
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  // Show game over screen with results
  showGameOverScreen(results);
}

function showGameOverScreen(results?: GameEndResponse): void {
  // Create game over screen
  const gameOverScreen = document.createElement('div');
  gameOverScreen.className = 'game-over-screen';
  gameOverScreen.innerHTML = `
    <div class="game-over-content">
      <h1 class="game-over-title">Game Over!</h1>
      <div class="final-stats">
        <div class="stat-item">
          <span class="stat-label">Final Score:</span>
          <span class="stat-value">${results?.finalScore || gameState.score}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Accuracy:</span>
          <span class="stat-value">${results?.accuracy || (gameState.totalReactions > 0 ? Math.round((gameState.correctReactions / gameState.totalReactions) * 100) : 0)}%</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Rounds:</span>
          <span class="stat-value">${results?.rounds || gameState.round}</span>
        </div>
      </div>
      <button class="play-again-button" id="play-again-button">Play Again</button>
    </div>
  `;
  
  // Hide game screen and show game over
  gameScreen.style.display = 'none';
  document.body.appendChild(gameOverScreen);
  
  // Add play again button event listener
  const playAgainButton = document.getElementById('play-again-button') as HTMLButtonElement;
  playAgainButton.addEventListener('click', () => {
    document.body.removeChild(gameOverScreen);
    showWelcomeScreen();
  });
}

function showWelcomeScreen(): void {
  gameScreen.style.display = 'none';
  welcomeScreen.style.display = 'block';
  gameState.gameActive = false;
  gameState.gameEnded = false;
  gameState.score = 0;
  gameState.totalReactions = 0;
  gameState.correctReactions = 0;
  gameState.round = 0;
  
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  updateUI();
}

function updateUI(): void {
  scoreElement.textContent = gameState.score.toString();
  totalReactionsElement.textContent = gameState.totalReactions.toString();
  correctReactionsElement.textContent = gameState.correctReactions.toString();
  roundElement.textContent = `${gameState.round}/${gameState.maxRounds}`;
  
  const accuracy = gameState.totalReactions > 0 
    ? Math.round((gameState.correctReactions / gameState.totalReactions) * 100)
    : 0;
  accuracyElement.textContent = `${accuracy}%`;
}

// Initialize the app
updateUI();
