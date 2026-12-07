import {Capacitor} from '@capacitor/core';
import {startAuthentication,startRegistration,browserSupportsWebAuthn} from '@simplewebauthn/browser';
import {api} from './api.ts';
const server='mullaji-gym-member:'+new URL(import.meta.env.VITE_API_ORIGIN||location.origin).host;
export async function localQuickSignInAvailable(){if(!Capacitor.isNativePlatform())return null;const {NativeBiometric}=await import('@capgo/capacitor-native-biometric');return (await NativeBiometric.isCredentialsSaved({server})).isSaved}
export async function quickSignIn(){
 if(Capacitor.isNativePlatform()){
  const {NativeBiometric,AccessControl}=await import('@capgo/capacitor-native-biometric');
  const saved=await NativeBiometric.getSecureCredentials({server});
  const response=await api('/auth/device','POST',{token:saved.password});
  await NativeBiometric.setCredentials({server,username:saved.username,password:response.deviceToken,accessControl:AccessControl.BIOMETRY_CURRENT_SET,authValidityDuration:0});return response;
 }
 if(!browserSupportsWebAuthn())throw new Error('This browser does not support passkeys. Use your password.');
 const optionsJSON=await api('/auth/passkey/options','POST',{});const response=await startAuthentication({optionsJSON});return api('/auth/passkey/verify','POST',response);
}
export async function enableQuickSignIn(){
 if(Capacitor.isNativePlatform()){
  const {NativeBiometric,AccessControl}=await import('@capgo/capacitor-native-biometric');const available=await NativeBiometric.isAvailable();if(!available.isAvailable)throw new Error('Enroll a fingerprint or device biometric in your phone settings first.');
  const {token}=await api('/security/device','POST',{});try{await NativeBiometric.setCredentials({server,username:'member-device',password:token,accessControl:AccessControl.BIOMETRY_CURRENT_SET,authValidityDuration:0})}catch(error){await api('/security/device/revoke','POST',{token}).catch(()=>{});throw error}return;
 }
 const optionsJSON=await api('/security/passkey/options','POST',{});const response=await startRegistration({optionsJSON});await api('/security/passkey/verify','POST',response);
}
export async function forgetQuickSignIn(){await api('/security/quick-signin','DELETE');if(Capacitor.isNativePlatform()){const {NativeBiometric}=await import('@capgo/capacitor-native-biometric');await NativeBiometric.deleteCredentials({server})}}
