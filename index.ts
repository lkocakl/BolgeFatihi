import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';
import './backgroundLocationTask';

// [YENİ] Bilinen ve zararsız offline hatalarını gizle
LogBox.ignoreLogs([
    'FirebaseError: Missing or insufficient permissions',
    'FirebaseError: Failed to get document because the client is offline',
    'AsyncStorage has been extracted from react-native'
]);

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);