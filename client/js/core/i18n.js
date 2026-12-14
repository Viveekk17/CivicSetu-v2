/**
 * i18n.js — English / Hindi labels.
 *
 * In HTML:  <span data-i18n="nav_dashboard">Dashboard</span>
 * In JS:    t('nav_dashboard')
 * The EN/HI button in the header calls toggleLanguage().
 */
const translations = {
  en: {
    nav_dashboard: 'Dashboard',
    nav_upload: 'Add Activity',
    nav_feed: 'Public Feed',
    nav_redeem: 'Redeem',
    nav_submissions: 'My Submissions',
    nav_analytics: 'Analytics',
    nav_ngos: 'NGOs',
    nav_community: 'Community',
    nav_report_issue: 'Report Issue',
    nav_tickets: 'My Tickets',
    nav_transactions: 'My Transactions',
    nav_about: 'About Us',
    logout: 'Logout',

    dash_welcome: 'Welcome back',
    dash_credits: 'Total Credits',
    dash_co2: 'CO₂ Saved',
    dash_trees: 'Trees Planted',
    dash_waste: 'Waste Cleared',

    upload_title: 'Add Activity',
    upload_subtitle: 'Capture or upload before & after photos to verify your impact',
    upload_location: 'Location',
    upload_detecting: 'Detecting location...',
    upload_camera_before: 'Before Photo',
    upload_camera_after: 'After Photo',
    upload_analyze: 'Upload & Verify',
    upload_processing: 'Processing...',
    upload_tag_members: 'Tag Members',
    upload_search_placeholder: 'Search users by name...',

    loading: 'Loading...',
  },
  hi: {
    nav_dashboard: 'डैशबोर्ड',
    nav_upload: 'गतिविधि जोड़ें',
    nav_feed: 'सार्वजनिक फ़ीड',
    nav_redeem: 'रिडीम',
    nav_submissions: 'मेरी प्रस्तुतियाँ',
    nav_analytics: 'एनालिटिक्स',
    nav_ngos: 'NGOs',
    nav_community: 'समुदाय',
    nav_report_issue: 'समस्या रिपोर्ट करें',
    nav_tickets: 'मेरे टिकट',
    nav_transactions: 'मेरे लेन-देन',
    nav_about: 'हमारे बारे में',
    logout: 'लॉग आउट',

    dash_welcome: 'वापसी पर स्वागत है',
    dash_credits: 'कुल क्रेडिट',
    dash_co2: 'CO₂ की बचत',
    dash_trees: 'लगाए गए पेड़',
    dash_waste: 'कचरा साफ़ किया',

    upload_title: 'गतिविधि जोड़ें',
    upload_subtitle: 'अपने प्रभाव को सत्यापित करने के लिए पहले और बाद की तस्वीरें लें या अपलोड करें',
    upload_location: 'स्थान',
    upload_detecting: 'स्थान का पता लगाया जा रहा है...',
    upload_camera_before: 'पहले की फोटो',
    upload_camera_after: 'बाद की फोटो',
    upload_analyze: 'अपलोड और सत्यापित करें',
    upload_processing: 'प्रक्रिया जारी है...',
    upload_tag_members: 'सदस्यों को टैग करें',
    upload_search_placeholder: 'नाम से उपयोगकर्ताओं को खोजें...',

    loading: 'लोड हो रहा है...',
  },
};

export const getLanguage = () => localStorage.getItem('language') || 'en';

/** Look up a label in the current language (falls back to English). */
export const t = (key) => translations[getLanguage()][key] ?? translations.en[key] ?? key;

/** Fill every [data-i18n] element on the page. */
export function applyTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.documentElement.lang = getLanguage();
}

export function toggleLanguage() {
  localStorage.setItem('language', getLanguage() === 'en' ? 'hi' : 'en');
  applyTranslations();
  window.dispatchEvent(new Event('language:changed'));
}
