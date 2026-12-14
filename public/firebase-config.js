import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js';
import { getAnalytics, isSupported } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-analytics.js';

const firebaseConfig = {
    apiKey: 'AIzaSyBQowje3_5e-102KvNLdszm18pRgrSphKc',
    authDomain: 'mnn-csi-database.firebaseapp.com',
    projectId: 'mnn-csi-database',
    storageBucket: 'mnn-csi-database.firebasestorage.app',
    messagingSenderId: '257130087666',
    appId: '1:257130087666:web:8336c692ee5470c710fc6b',
    measurementId: 'G-P18HEP3WG3'
};

const app = initializeApp(firebaseConfig);

isSupported()
    .then((supported) => {
        if (supported) getAnalytics(app);
    })
    .catch((error) => {
        console.error('Firebase Analytics initialization failed.', error);
    });
