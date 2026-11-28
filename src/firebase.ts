import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  addDoc,
} from 'firebase/firestore';

export const PRIMARY_ADMIN_EMAIL = 'michael@sup.org.il';

const firebaseConfig = {
  apiKey: 'AIzaSyDaxK0clhbSwiLs2XvGur_4zcfb3BTj3T8',
  authDomain: 'projectstatus-sup.firebaseapp.com',
  projectId: 'projectstatus-sup',
  storageBucket: 'projectstatus-sup.firebasestorage.app',
  messagingSenderId: '733312802093',
  appId: '1:733312802093:web:80acf54b560e832a0487a4',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
};

// Сжатие скриншота в лёгкий WebP для бесплатного хранения в Firestore (без Blaze Storage)
export const compressScreenshotWebP = (dataUrl: string, maxWidth = 1280, quality = 0.78): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const webp = canvas.toDataURL('image/webp', quality);
      resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

// Запись в Журнал действий (Audit Log)
export const writeAuditLog = async (params: {
  actorUid: string;
  actorName: string;
  actorPc?: string;
  projectNum?: string;
  action: string;
  details?: string;
}) => {
  try {
    await addDoc(collection(db, 'audit_logs'), {
      ...params,
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Audit log write error:', e);
  }
};

// Создание/обновление профиля пользователя при регистрации или первом входе
export const ensureUserProfile = async (
  uid: string,
  email: string,
  extra?: { fullName?: string; pcNumber?: string; position?: string }
) => {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const isPrimaryAdmin = normalizedEmail === PRIMARY_ADMIN_EMAIL;
  const userRef = doc(db, 'users', uid);

  const profileData = {
    uid,
    email: normalizedEmail,
    role: isPrimaryAdmin ? 'admin' : 'pending',
    fullName: extra?.fullName?.trim() || (isPrimaryAdmin ? 'Михаил Рябков' : ''),
    pcNumber: extra?.pcNumber?.trim() || '',
    position: extra?.position?.trim() || (isPrimaryAdmin ? 'Ведущий инженер / Admin' : ''),
    notificationPrefs: {
      taskAssigned: true,
      taskReturned: true,
      projectQuestion: true,
      readyToSend: true,
      dailyReminder: true,
    },
    createdAt: new Date().toISOString(),
  };

  await setDoc(userRef, profileData, { merge: true });
  return profileData;
};

// Отправка уведомления конкретному сотруднику
export const sendAppNotification = async (params: {
  recipientUid: string;
  projectNum?: string;
  taskId?: string;
  type: 'taskAssigned' | 'taskReturned' | 'projectQuestion' | 'readyToSend' | 'system';
  title: string;
  body: string;
}) => {
  if (!params.recipientUid) return;
  try {
    await addDoc(collection(db, 'notifications'), {
      ...params,
      read: false,
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Notification send error:', e);
  }
};
