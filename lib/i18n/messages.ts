export type Locale = 'en' | 'hi';

export interface Messages {
  nav: {
    studio: string;
    encode: string;
    decode: string;
    forensics: string;
    vault: string;
    dashboard: string;
    wiki: string;
    security: string;
    signIn: string;
    lock: string;
  };
  home: {
    heroTitle: string;
    heroSubtitle: string;
    ctaStudio: string;
    ctaEncode: string;
    ctaDecode: string;
    ctaVault: string;
  };
  settings: {
    title: string;
    saved: string;
  };
}

export const MESSAGES: Record<Locale, Messages> = {
  en: {
    nav: {
      studio: 'Studio',
      encode: 'Encode',
      decode: 'Decode',
      forensics: 'Forensics',
      vault: 'Vault',
      dashboard: 'Dashboard',
      wiki: 'Wiki',
      security: 'Security',
      signIn: 'Sign in',
      lock: 'Lock',
    },
    home: {
      heroTitle: 'Encrypt it, hide it, share it, and measure how detectable it is, all in the browser.',
      heroSubtitle:
        'No cryptography degree needed. Pick a file, type your message, and set a password — StealthDrop locks and hides your data locally before anything ever leaves your device.',
      ctaStudio: 'Open Multi-Media Studio',
      ctaEncode: 'Quick Image Encode',
      ctaDecode: 'Reveal a Secret',
      ctaVault: 'Open Private Vault →',
    },
    settings: {
      title: 'Settings',
      saved: 'Settings saved.',
    },
  },
  hi: {
    nav: {
      studio: 'स्टूडियो',
      encode: 'एन्कोड',
      decode: 'डिकोड',
      forensics: 'फ़ोरेंसिक',
      vault: 'वॉल्ट',
      dashboard: 'डैशबोर्ड',
      wiki: 'विकी',
      security: 'सुरक्षा',
      signIn: 'साइन इन',
      lock: 'लॉक',
    },
    home: {
      heroTitle: 'एन्क्रिप्ट करें, छिपाएं, साझा करें और जांचें कि यह कितना पहचाना जा सकता है — सब ब्राउज़र में।',
      heroSubtitle:
        'क्रिप्टोग्राफ़ी की जटिलता के बिना: फ़ाइल चुनें, संदेश लिखें और पासवर्ड सेट करें — डेटा आपके डिवाइस से बाहर जाने से पहले ही लॉक और छिपा दिया जाता है।',
      ctaStudio: 'मल्टी-मीडिया स्टूडियो खोलें',
      ctaEncode: 'त्वरित इमेज एन्कोड',
      ctaDecode: 'गुप्त संदेश खोलें',
      ctaVault: 'निजी वॉल्ट खोलें →',
    },
    settings: {
      title: 'सेटिंग्स',
      saved: 'सेटिंग्स सहेजी गईं।',
    },
  },
};
