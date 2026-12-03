import {
    collection as catalogCollection,
    doc as catalogDoc,
    getDoc as catalogGetDoc,
    onSnapshot as catalogSnapshot
} from 'firebase/firestore';

import { serverlessStoreApi } from './serverlessApi';
import {
    collection as bugReportCollection,
    addDoc as bugReportAddDoc,
    serverTimestamp as bugReportTimestamp
} from 'firebase/firestore';

import {
    doc as profileDoc,
    updateDoc as profileUpdateDoc,
    serverTimestamp as profileServerTimestamp
} from 'firebase/firestore';

import {
    collection as notificationCollection,
    query as notificationQuery,
    where as notificationWhere,
    orderBy as notificationOrderBy,
    limit as notificationLimit,
    onSnapshot as notificationSnapshot,
    doc as notificationDoc,
    updateDoc as notificationUpdate,
    deleteDoc as notificationDelete
} from 'firebase/firestore';




import { auth, db } from './firebase';



export interface Post {
  id?: string;
  authorId: string;
  authorName: string;
  authorHandle?: string;
  authorAvatar?: string;
  authorIsVerified?: boolean;
  content: string;
  imageUrl?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'audio' | 'video';
  mediaAspectRatio?: number;
  likes: number;
  likedBy?: string[];
  allowComments?: boolean;
  createdAt: any;
  isGlobal?: boolean;
  albumId?: string;
  songTitle?: string;
  trackNumber?: number;
  isMovie?: boolean;
  isMusicVideo?: boolean;
  videoCategory?: 'movie' | 'tv_show' | 'anime' | 'cartoon' | 'other';
  movieRating?: string;
  movieDuration?: string;
  targetUserId?: string;
  clanId?: string;
  isApproved?: boolean;
}

export interface Album {
  id?: string;
  title: string;
  authorId: string;
  authorName: string;
  coverUrl: string;
  songIds: string[];
  isGlobal?: boolean;
  createdAt: any;
}

export interface Message {
  id?: string;
  senderId: string;
  senderName: string;
  text: string;
  streamId: string; // Isolated to specific stream
  isSystem?: boolean;
  createdAt: any;
}

export interface Notification {
  id?: string;
  userId: string;
  title: string;
  message: string;
  type: 'alert' | 'system' | 'social';
  read: boolean;
  senderId?: string;
  requestId?: string;
  createdAt: any;
}

export interface Comment {
  id?: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorHandle?: string;
  authorAvatar?: string;
  content: string;
  createdAt: any;
}

export interface FriendRequest {
  id?: string;
  senderId: string;
  receiverId: string;
  status: 'pending' | 'accepted' | 'denied';
  createdAt: any;
}

export interface Friend {
  id?: string;
  users: string[];
  createdAt: any;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  handle?: string;
  photoURL: string;
  bannerURL?: string;
  bio: string;
  level?: number;
  points?: number;
  reputation?: number;
  sector?: string;
  streamerStatus?: 'none' | 'applied' | 'approved' | 'pending_review';
  creator_status?: 'none' | 'pending' | 'approved' | 'rejected' | 'suspended';
  creator_permissions?: string[];
  creator_roles?: string[];
  isVerified?: boolean;
  isAdmin?: boolean;
  isStaff?: boolean;
  isVIP?: boolean;
  shippingAddresses?: any[];
  shippingRevision?: number;
  shippingSyncStatus?: 'pending' | 'failed' | 'synced' | 'not_required';
  wishlist?: string[];
  stripeCustomerId?: string;
  updatedAt?: any;
}

export interface DirectMessage {
  id?: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  text: string;
  createdAt: any;
}

export interface Conversation {
  id?: string;
  participants: string[];
  lastMessage?: string;
  lastSenderName?: string;
  updatedAt: any;
}

export interface Report {
  id?: string;
  reporterId: string;
  targetId: string;
  targetType: 'user' | 'post' | 'comment' | 'clan';
  targetName?: string;
  reason: string;
  description?: string;
  status: 'pending' | 'reviewed' | 'resolved';
  createdAt: any;
}

export interface BugReport {
  id?: string;
  reporterId: string;
  title: string;
  description: string;
  status: 'open' | 'in-progress' | 'closed';
  createdAt: any;
}

export interface Block {
  id?: string;
  blockerId: string;
  blockedId: string;
  createdAt: any;
}

export interface StreamerApplication {
  id?: string;
  userId: string;
  userName: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: any;
}

export interface Clan {
  id?: string;
  name: string;
  description: string;
  about?: string;
  rules?: string;
  ownerId: string;
  photoURL?: string;
  bannerURL?: string;
  isPrivate?: boolean;
  memberCount: number;
  createdAt: any;
  updatedAt?: any;
}

export interface ClanMember {
  id?: string;
  clanId: string;
  userId: string;
  role: 'member' | 'officer' | 'owner';
  joinedAt: any;
}

export interface Product {
  id?: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  category: 'Music' | 'Merch' | 'Digital' | 'VIP' | 'Storage';
  imageUrl?: string;
  imageObjectKey?: string;
  imageVariantUrls?: string[];
  imageVariantObjectKeys?: string[];
  stock?: number;
  authorId?: string;
  externalUrl?: string;
  storageCapacityGB?: number;
  stripeProductId?: string;
  stripePriceId?: string;
  hasDownload?: boolean;
  createdAt: any;
}

export interface SubscriptionPlan {
  id?: string;
  name: string;
  description: string;
  price: number;
  interval: 'month' | 'year';
  type: 'recurring' | 'one-time' | 'donation';
  imageUrl?: string;
  isVIP?: boolean;
  stripeProductId?: string;
  stripePriceId?: string;
  createdAt: any;
  updatedAt?: any;
}

export interface Purchase {
  id: string;
  userId: string;
  transactionId: string;
  amount: number;
  currency: string;
  type: string;
  planId: string;
  customerEmail?: string;
  status: string;
  createdAt: any;
}

const cleanData = (data: any) => {
  const clean = { ...data };
  Object.keys(clean).forEach(key => {
    if (clean[key] === undefined) {
      delete clean[key];
    }
  });
  return clean;
};



// Album Services






// Post Services


// Notification Services

// GR_STORE_NOTIFICATIONS_API_CLIENT

function normalizeNotificationDate(value: any): any {
    if (!value) return value;

    const seconds = value.seconds ?? value._seconds;
    const nanoseconds =
        value.nanoseconds ?? value._nanoseconds ?? 0;

    const date = typeof seconds === 'number'
        ? new Date(seconds * 1000 + nanoseconds / 1000000)
        : new Date(value);

    if (Number.isNaN(date.getTime())) {
        return value;
    }

    return {
        seconds: Math.floor(date.getTime() / 1000),
        nanoseconds,
        toDate: () => new Date(date.getTime()),
        toMillis: () => date.getTime()
    };
}

export const subscribeToNotifications = (
    userId: string,
    callback: (notifications: Notification[]) => void
): (() => void) => {
    if (!auth.currentUser || auth.currentUser.uid !== userId) {
        callback([]);
        return () => {};
    }

    let active = true;

    const notificationsQuery = notificationQuery(
        notificationCollection(db, 'notifications'),
        notificationWhere('userId', '==', userId),
        notificationOrderBy('createdAt', 'desc'),
        notificationLimit(100)
    );

    const unsubscribe = notificationSnapshot(
        notificationsQuery,
        (snapshot) => {
            if (!active || auth.currentUser?.uid !== userId) {
                return;
            }

            const notifications = snapshot.docs.map((item) => {
                const data = item.data();

                return {
                    id: item.id,
                    userId: data.userId,
                    title: data.title,
                    message: data.message,
                    type: data.type,
                    read: data.read === true,
                    senderId: data.senderId,
                    requestId: data.requestId,
                    createdAt: data.createdAt
                } as Notification;
            });

            callback(notifications);
        },
        (error) => {
            if (active && auth.currentUser?.uid === userId) {
                console.error(
                    'Store notification subscription failed:',
                    error.code
                );
                callback([]);
            }
        }
    );

    return () => {
        active = false;
        unsubscribe();
    };
};

export const markNotificationAsRead = async (
    notificationId: string
): Promise<void> => {
    if (!auth.currentUser) {
        throw new Error('Authentication required.');
    }

    if (!/^[A-Za-z0-9_-]{1,150}$/.test(notificationId)) {
        throw new Error('Invalid notification identifier.');
    }

    await notificationUpdate(
        notificationDoc(db, 'notifications', notificationId),
        { read: true }
    );

    window.dispatchEvent(
        new Event('gr-store-notifications-updated')
    );
};

export const deleteNotification = async (
    notificationId: string
): Promise<void> => {
    if (!auth.currentUser) {
        throw new Error('Authentication required.');
    }

    if (!/^[A-Za-z0-9_-]{1,150}$/.test(notificationId)) {
        throw new Error('Invalid notification identifier.');
    }

    await notificationDelete(
        notificationDoc(db, 'notifications', notificationId)
    );

    window.dispatchEvent(
        new Event('gr-store-notifications-updated')
    );
};

// User Profile Services


export const updateProfile = async (
    userId: string,
    updates: Partial<UserProfile>
): Promise<void> => {
    if (!auth.currentUser || auth.currentUser.uid !== userId) {
        throw new Error('Unauthorized profile update.');
    }

    const allowed = new Set([
        'displayName',
        'handle',
        'photoURL',
        'bannerURL',
        'bio',
        'wishlist'
    ]);

    const cleaned = cleanData(updates);

    const payload: Record<string, any> = {};

    for (const [key, value] of Object.entries(cleaned)) {
        if (!allowed.has(key)) {
            throw new Error('Protected profile field: ' + key);
        }

        if (key === 'displayName') {
            if (
                typeof value !== 'string' ||
                value.length >= 100
            ) {
                throw new Error('Invalid display name.');
            }
        }

        if (key === 'handle') {
            if (
                typeof value !== 'string' ||
                value.length > 80
            ) {
                throw new Error('Invalid account handle.');
            }
        }

        if (key === 'bio') {
            if (
                typeof value !== 'string' ||
                value.length > 2000
            ) {
                throw new Error('Invalid profile biography.');
            }
        }

        if (key === 'photoURL' || key === 'bannerURL') {
            if (
                typeof value !== 'string' ||
                value.length > 2048
            ) {
                throw new Error('Invalid profile image URL.');
            }

            if (value !== '') {
                const parsed = new URL(value);

                if (parsed.protocol !== 'https:') {
                    throw new Error('HTTPS image URL required.');
                }
            }
        }

        if (key === 'wishlist') {
            if (
                !Array.isArray(value) ||
                value.length > 500 ||
                !value.every(
                    item =>
                        typeof item === 'string' &&
                        /^[A-Za-z0-9_-]{1,150}$/.test(item)
                )
            ) {
                throw new Error('Invalid wishlist.');
            }

            payload[key] = [...new Set(value)];
            continue;
        }

        payload[key] = value;
    }

    if (Object.keys(payload).length === 0) {
        throw new Error('No profile updates supplied.');
    }

    if (auth.currentUser?.uid !== userId) {
        throw new Error('Customer session changed.');
    }

    payload.updatedAt = profileServerTimestamp();

    await profileUpdateDoc(
        profileDoc(db, 'users', userId),
        payload
    );

    window.dispatchEvent(
        new Event('gr-store-profile-updated')
    );
};





// Chat Services
















// Reporting & Safety Services


async function submitDirectBugReport(
    path: string,
    options: { method?: string; body?: any }
): Promise<any> {
    const customer = auth.currentUser;

    if (!customer) {
        throw new Error('Authentication required.');
    }

    if (options.method !== 'POST') {
        throw new Error('Invalid bug report operation.');
    }

    const report = typeof options.body === 'string'
        ? JSON.parse(options.body)
        : options.body;

    if (!report || typeof report !== 'object') {
        throw new Error('Invalid bug report.');
    }

    if (
        report.reporterId !== undefined &&
        report.reporterId !== customer.uid
    ) {
        throw new Error('Unauthorized reporter identity.');
    }

    const title = typeof report.title === 'string'
        ? report.title.trim()
        : '';

    const description =
        typeof report.description === 'string'
            ? report.description.trim()
            : '';

    if (!title || title.length > 250) {
        throw new Error('Invalid bug report title.');
    }

    if (!description || description.length > 5000) {
        throw new Error('Invalid bug report description.');
    }

    if (auth.currentUser?.uid !== customer.uid) {
        throw new Error('Customer session changed.');
    }

    const reference = await bugReportAddDoc(
        bugReportCollection(db, 'bugReports'),
        {
            reporterId: customer.uid,
            title,
            description,
            createdAt: bugReportTimestamp()
        }
    );

    return {
        success: true,
        id: reference.id
    };
}

export const submitBugReport = async (
    report: Omit<BugReport, 'id' | 'createdAt' | 'status'>
) => {
    const result = await submitDirectBugReport('/account/bug-reports', {
        method: 'POST',
        body: JSON.stringify({
            reporterId: report.reporterId,
            title: report.title,
            description: report.description
        })
    });

    if (!result.success || !result.reportId) {
        throw new Error('Bug report submission failed');
    }

    return {
        id: result.reportId
    };
};







// Blocking Services








// Clan Services




















// Store Services







// GR_STORE_PRODUCT_READ_CLIENT


function catalogDateMillis(value: any): number {
    const normalized = normalizeNotificationDate(value);

    if (typeof normalized?.toMillis === 'function') {
        const result = normalized.toMillis();
        return Number.isFinite(result) ? result : 0;
    }

    return 0;
}

function compareCatalogDates(
    a: { createdAt: any; id?: string },
    b: { createdAt: any; id?: string }
): number {
    return (
        catalogDateMillis(b.createdAt) -
        catalogDateMillis(a.createdAt)
    ) || (a.id || '').localeCompare(b.id || '');
}

function normalizeCatalogProduct(
    id: string,
    data: Record<string, any>
): Product {
    const fields = [
        'name',
        'description',
        'price',
        'currency',
        'category',
        'imageUrl',
        'imageObjectKey',
        'imageVariantUrls',
        'imageVariantObjectKeys',
        'stock',
        'authorId',
        'externalUrl',
        'storageCapacityGB',
        'stripeProductId',
        'stripePriceId'
    ] as const;

    const product: Record<string, any> = { id };

    for (const field of fields) {
        if (data[field] !== undefined) {
            product[field] = data[field];
        }
    }

    product.hasDownload = data.hasDownload === true;

    product.createdAt = normalizeNotificationDate(
        data.createdAt
    );

    return product as Product;
}

function normalizeCatalogPlan(
    id: string,
    data: Record<string, any>
): SubscriptionPlan {
    const fields = [
        'name',
        'description',
        'price',
        'interval',
        'type',
        'imageUrl',
        'isVIP',
        'stripeProductId',
        'stripePriceId'
    ] as const;

    const plan: Record<string, any> = { id };

    for (const field of fields) {
        if (data[field] !== undefined) {
            plan[field] = data[field];
        }
    }

    plan.createdAt = normalizeNotificationDate(
        data.createdAt
    );

    if (data.updatedAt !== undefined) {
        plan.updatedAt = normalizeNotificationDate(
            data.updatedAt
        );
    }

    return plan as SubscriptionPlan;
}

export const subscribeToProducts = (
    callback: (products: Product[]) => void
) => {
    let stopped = false;

    const unsubscribe = catalogSnapshot(
        catalogCollection(db, 'products'),
        snapshot => {
            if (stopped) return;

            const products = snapshot.docs.map(document =>
                normalizeCatalogProduct(
                    document.id,
                    document.data()
                )
            );

            products.sort(compareCatalogDates);

            callback(products);
        },
        error => {
            if (!stopped) {
                console.error(
                    'Product synchronization failed:',
                    error
                );
            }
        }
    );

    return () => {
        stopped = true;
        unsubscribe();
    };
};

export const getProduct = async (
    productId: string
): Promise<Product | null> => {
    if (
        typeof productId !== 'string' ||
        !productId ||
        productId.includes('/') ||
        productId === '.' ||
        productId === '..'
    ) {
        return null;
    }

    const snapshot = await catalogGetDoc(
        catalogDoc(db, 'products', productId)
    );

    if (!snapshot.exists()) {
        return null;
    }

    return normalizeCatalogProduct(
        snapshot.id,
        snapshot.data()
    );
};

export const getCustomerPurchases = async (): Promise<Purchase[]> => {
    const customer = auth.currentUser;

    if (!customer) {
        throw new Error('Authentication required');
    }

    const purchases = await serverlessStoreApi<Purchase[]>(
        'storePurchaseHistory',
        {
            method: 'GET'
        }
    );

    if (auth.currentUser?.uid !== customer.uid) {
        throw new Error('Authentication session changed');
    }

    if (!Array.isArray(purchases)) {
        throw new Error('Invalid purchase history response');
    }

    return purchases.map(purchase => {
        if (
            !purchase ||
            typeof purchase !== 'object' ||
            typeof purchase.id !== 'string' ||
            !purchase.id ||
            purchase.userId !== customer.uid
        ) {
            throw new Error('Invalid purchase record');
        }

        return {
            ...purchase,
            createdAt: normalizeNotificationDate(
                purchase.createdAt
            )
        };
    });
};



// Subscription Plan Services







export const subscribeToSubscriptionPlans = (
    callback: (plans: SubscriptionPlan[]) => void
) => {
    let stopped = false;

    const unsubscribe = catalogSnapshot(
        catalogCollection(db, 'subscriptionPlans'),
        snapshot => {
            if (stopped) return;

            const plans = snapshot.docs.map(document =>
                normalizeCatalogPlan(
                    document.id,
                    document.data()
                )
            );

            plans.sort(compareCatalogDates);

            callback(plans);
        },
        error => {
            if (!stopped) {
                console.error(
                    'Failed to retrieve subscription plans:',
                    error
                );
            }
        }
    );

    return () => {
        stopped = true;
        unsubscribe();
    };
};
