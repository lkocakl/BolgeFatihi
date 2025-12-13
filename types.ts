import { Timestamp } from 'firebase/firestore';

export interface Quest {
    id: string;
    type: 'DISTANCE' | 'TIME' | 'SCORE' | 'CONQUER';
    target: number;
    progress: number;
    reward: number;
    descriptionKey: string;
    descriptionParams: any;
    isClaimed: boolean;
}

export interface PrivacyZone {
    latitude: number;
    longitude: number;
    radius: number;
    isEnabled: boolean;
}

export interface UserProfile {
    uid?: string;
    username: string;
    email?: string;
    profileImage?: string;
    totalScore: number;
    totalDistance: number;
    totalRoutes: number;
    weeklyScore: number;
    friends: string[];
    inventory: {
        activeColor: string;
        colors: string[];
        shields: number;
        activePotion?: string;
    };
    privacyZone?: PrivacyZone;
    dailyQuests?: Quest[];
    lastQuestDate?: string;
    expoPushToken?: string;
    createdAt?: Timestamp;
}