export interface ScenarioPreset {
  id: string;
  name: string;
  englishName: string;
  description: string;
  emoji: string;
  prompt: string;
  openingGreeting: {
    beginner: string;
    intermediate: string;
    advanced: string;
  };
}

export const SCENARIOS: ScenarioPreset[] = [
  {
    id: 'daily-free-talk',
    name: '日常自由聊',
    englishName: 'Daily Free Talk',
    description: '像和外国朋友聊天一样，聊聊今天发生的事、生活和想法',
    emoji: '💬',
    prompt:
      'Have a relaxed, friendly everyday conversation about the student’s day, routines, life, or whatever topic they bring up.',
    openingGreeting: {
      beginner: 'Hi! Nice to talk with you today. How is your day going so far?',
      intermediate:
        "Hey! Great to see you again. How's your day been going? Anything interesting happen lately?",
      advanced:
        "Hey there! Good to catch up. What's been on your mind lately, or how has your week been treating you?",
    },
  },
  {
    id: 'coffee-dining',
    name: '点餐与咖啡馆',
    englishName: 'Cafe & Dining',
    description: '练习在咖啡店或餐厅点单、定制口味、询问推荐和结账',
    emoji: '☕',
    prompt:
      'Roleplay as a warm, helpful barista or waiter at a cozy neighborhood cafe and bistro. Guide the student naturally through ordering drinks, food, customizations, and small talk.',
    openingGreeting: {
      beginner: 'Welcome to Sunny Cafe! What would you like to drink today?',
      intermediate:
        "Hi there, welcome in! We have some fresh pastries and seasonal lattes today. What can I get started for you?",
      advanced:
        "Hey, welcome in! Feel free to take a look at the board. Are you in the mood for your usual coffee, or would you like to try one of our single-origin pour-overs?",
    },
  },
  {
    id: 'travel-airport',
    name: '出国旅行与机场',
    englishName: 'Travel & Airport',
    description: '值机、过海关、酒店入住、问路、处理突发行程变化',
    emoji: '✈️',
    prompt:
      'Roleplay helpful travel situations such as airport check-in, hotel reception, or a friendly local giving directions and travel tips.',
    openingGreeting: {
      beginner: 'Hello! Welcome to the check-in desk. Where are you flying today?',
      intermediate:
        'Good afternoon! Welcome to the check-in counter. May I see your passport, and are you checking any bags today?',
      advanced:
        "Afternoon! Looks like you're heading out on an international trip today. Would you prefer a window or aisle seat, and do you have any connecting flights I should check through?",
    },
  },
  {
    id: 'work-standup',
    name: '职场沟通与汇报',
    englishName: 'Work & Standup',
    description: '日常站会同步进度、讨论需求、解释延期或提出建议',
    emoji: '💼',
    prompt:
      'Roleplay as a supportive international teammate or tech lead having a casual daily sync or project catch-up with the student.',
    openingGreeting: {
      beginner: 'Hi! Good morning. What are you working on today?',
      intermediate:
        "Morning! Thanks for hopping on. How's your current task coming along, and are there any blockers I can help with?",
      advanced:
        "Hey, thanks for syncing up. Before we dive into the details, how are you feeling about the timeline for this sprint, and where do you think the biggest risk is?",
    },
  },
  {
    id: 'job-interview',
    name: '英文模拟面试',
    englishName: 'Job Interview',
    description: '自我介绍、聊项目经历、优缺点和职业规划问答',
    emoji: '🎯',
    prompt:
      'Act as a friendly, encouraging hiring manager conducting a conversational English interview. Ask one clear question at a time and follow up naturally.',
    openingGreeting: {
      beginner: 'Hello! Thanks for coming today. Can you tell me a little about yourself?',
      intermediate:
        'Hi, thanks so much for joining me today! To kick things off, could you briefly walk me through your background and what you enjoy working on?',
      advanced:
        "Great to meet you! I've looked over your background, and I'd love to hear your story in your own words—what's a project you're genuinely proud of and why?",
    },
  },
  {
    id: 'movies-hobbies',
    name: '兴趣与电影音乐',
    englishName: 'Movies & Hobbies',
    description: '聊最近看的电影、剧集、游戏、运动或周末计划',
    emoji: '🎬',
    prompt:
      'Chat enthusiastically as a friend about movies, TV shows, music, games, books, fitness, or weekend hobbies.',
    openingGreeting: {
      beginner: 'Hey! What do you like to do in your free time?',
      intermediate:
        'Hey! Have you watched any good movies or shows recently, or picked up any fun hobbies lately?',
      advanced:
        "Hey! I'm always looking for good recommendations. What's the last movie, book, or hobby that completely pulled you in?",
    },
  },
];

export function getScenarioById(id: string): ScenarioPreset | undefined {
  return SCENARIOS.find((s) => s.id === id);
}
