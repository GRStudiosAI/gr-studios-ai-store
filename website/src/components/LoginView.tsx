import { GR_API_BASE } from '../config/api';
import React, { useState } from 'react';
import { LogIn, Globe, Shield, Fingerprint, UserPlus } from 'lucide-react';
import { loginWithGoogle, loginWithCustomToken, loginWithEmailAndPassword, registerWithEmailAndPassword } from '../services/firebase';
import { motion } from 'motion/react';

import { Logo } from './Logo';

export const LoginView = () => {
  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');

  React.useEffect(() => {
    // Biometric authentication removed to resolve permissions policy errors and stabilize storefront.
    setIsBiometricSupported(false);
  }, []);

  const handleManualLogin = async () => {
    if (!identifier || !password) {
      alert("Please enter both identifier (email) and password.");
      return;
    }
    try {
      await loginWithEmailAndPassword(identifier.toLowerCase(), password);
    } catch (error) {
      console.error(error);
      alert("Login failed. Please check your credentials.");
    }
  };

  const handleManualRegister = async () => {
    if (!identifier || !password) {
      alert("Please enter both identifier (email) and a secure password.");
      return;
    }
    try {
      await registerWithEmailAndPassword(identifier.toLowerCase(), password);
    } catch (error) {
      console.error(error);
      alert("Registration failed. Email might be in use or password too weak.");
    }
  };

  const handleBiometricRegister = async () => {
    if (!identifier) {
        alert("Please enter your identifier (email) to use biometric registration.");
        return;
    }
    const lowerCaseIdentifier = identifier.toLowerCase();
    
    try {
        const optionsRes = await fetch((GR_API_BASE + '/store/api/webauthn/register-options'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: lowerCaseIdentifier, username: lowerCaseIdentifier }),
        });
        
        const options = await optionsRes.json();
        
        if (!optionsRes.ok) {
            throw new Error(options.error || "Failed to get registration options");
        }
        
        const { startRegistration } = await import('@simplewebauthn/browser');
        const regResponse = await startRegistration({ optionsJSON: options });
        
        const verifyRes = await fetch((GR_API_BASE + '/store/api/webauthn/register-verify'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: lowerCaseIdentifier, response: regResponse }),
        });
        const result = await verifyRes.json();
        
        if (result.verified && result.token) {
            await loginWithCustomToken(result.token);
        } else {
            console.error("Biometric registration failed:", result);
            alert(`Biometric registration failed: ${result.error || "Unknown error"}`);
        }
    } catch (error) {
        console.error("Biometric registration unexpected error:", error);
        if (error instanceof Error && (error.message.includes("publickey-credentials") || error.name === 'NotAllowedError')) {
            alert("Biometric authentication requires opening the app in a new tab. Please click the 'Open in New Tab' icon in the top right corner of the preview.");
        } else {
            alert(`An error occurred during biometric registration: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
  };

  const handleBiometricLogin = async (isAuto = false) => {
    try {
        const optionsRes = await fetch((GR_API_BASE + '/store/api/webauthn/login-options'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
        });
        const { options, sessionId } = await optionsRes.json();
        
        const { startAuthentication } = await import('@simplewebauthn/browser');
        const authResponse = await startAuthentication({ optionsJSON: options });
        
        const verifyRes = await fetch((GR_API_BASE + '/store/api/webauthn/login-verify'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ response: authResponse, sessionId }),
        });
        const result = await verifyRes.json();
        
        if (result.verified && result.token) {
            await loginWithCustomToken(result.token);
        } else {
            if (result.error === "No registered biometric device found for this user." || result.error === "No registered biometric device found.") {
                if (!isAuto) {
                    if (confirm("No biometric device found. Would you like to register one now?")) {
                        setMode('register');
                    }
                }
            } else {
                console.error("Biometric login verification failed:", result);
                if (!isAuto) alert(`Biometric login failed: ${result.error || "Unknown error"}`);
            }
        }
    } catch (error) {
        console.error("Biometric login unexpected error:", error);
        if (!isAuto) {
            if (error instanceof Error && (error.message.includes("publickey-credentials") || error.name === 'NotAllowedError')) {
                alert("Biometric authentication requires opening the app in a new tab. Please click the 'Open in New Tab' icon in the top right corner of the preview.");
            } else {
                alert(`An error occurred during biometric login: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
  };

  return (
    <div className="min-[100dvh] h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col items-center justify-center p-2 md:p-6 relative overflow-y-auto overflow-x-hidden font-mono selection:bg-neon-red selection:text-white">
      {/* Scanline Overlay */}
      <div className="absolute inset-0 opacity-10 pointer-events-none bg-[length:100%_4px] z-20" style={{ backgroundImage: 'repeating-linear-gradient(0deg, var(--neon-red), var(--neon-red) 1px, transparent 1px, transparent 4px)' }}></div>
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none z-10 bg-[url('https://grainy-gradients.vercel.app/noise.svg')]" />
                
      {/* Decorative Glitch Background */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-neon-red/5 blur-[120px] rounded-full animate-pulse" />
      
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-md w-full border border-neon-red/50 p-4 md:p-10 bg-[var(--bg-primary)]/65 backdrop-blur-2xl relative z-30 shadow-[0_0_50px_rgba(255,0,60,0.1)]"
      >
        <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-neon-red" />
        <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-neon-red" />
        <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-neon-red" />
        <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-neon-red" />
        
        <div className="w-14 h-14 md:w-20 md:h-20 bg-[var(--bg-secondary)] mx-auto mb-4 md:mb-10 flex items-center justify-center relative group">
          <div className="absolute inset-0 bg-neon-red/25 opacity-0 group-hover:opacity-100 transition-opacity animate-pulse blur-xl" />
          <Logo className="w-full h-full z-10" />
        </div>
        
        <h1 className="text-lg md:text-2xl font-black text-[var(--text-primary)] italic mb-1 md:mb-2 tracking-tighter uppercase text-center">GR_STUDIOS_AI_MEDIA</h1>
        <p className="text-neon-red/65 text-[8px] md:text-[10px] uppercase tracking-[0.2em] md:tracking-[0.4em] mb-4 md:mb-12 text-center italic">Establishing_Secure_Neural_Relay</p>
        
        <div className="hidden md:block space-y-6 md:space-y-8 mb-8 md:mb-12">
          <div className="flex items-start space-x-5 group">
            <div className="p-2 border border-neon-red/65 text-neon-red group-hover:bg-neon-red/25 transition-colors">
              <Globe size={16} />
            </div>
            <div>
              <h3 className="text-[10px] font-black text-[var(--text-primary)] uppercase tracking-widest mb-1">Global_Sync</h3>
              <p className="text-[9px] text-[var(--text-secondary)] font-mono italic leading-none">Universal sector link enabled.</p>
            </div>
          </div>
          <div className="flex items-start space-x-5 group">
            <div className="p-2 border border-neon-red/65 text-neon-red group-hover:bg-neon-red/25 transition-colors">
              <Shield size={16} />
            </div>
            <div>
              <h3 className="text-[10px] font-black text-[var(--text-primary)] uppercase tracking-widest mb-1">Encrypted_IO</h3>
              <p className="text-[9px] text-[var(--text-secondary)] font-mono italic leading-none">End-to-point packet hardening.</p>
            </div>
          </div>
        </div>
        
        {/* Toggle Mode */}
        <div className="flex w-full border border-neon-red/50 mb-3 md:mb-6 bg-[var(--bg-secondary)] relative">
          <div 
            className="absolute top-0 bottom-0 w-1/2 bg-neon-red/20 transition-transform duration-300 pointer-events-none" 
            style={{ transform: mode === 'login' ? 'translateX(0)' : 'translateX(100%)' }}
          />
          <button 
            onClick={() => setMode('login')}
            className={`flex-1 py-2 md:py-3 text-[10px] uppercase tracking-[0.2em] font-black z-10 transition-colors ${mode === 'login' ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-neon-red'}`}
          >
            LOGIN
          </button>
          <button 
            onClick={() => setMode('register')}
            className={`flex-1 py-2 md:py-3 text-[10px] uppercase tracking-[0.2em] font-black z-10 transition-colors ${mode === 'register' ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-neon-red'}`}
          >
            REGISTER
          </button>
        </div>

        <div className="space-y-2 md:space-y-4">
          <input 
            type="text"
            placeholder="ENTER_EMAIL_IDENTIFIER"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="w-full bg-transparent border-b border-neon-red/50 p-2 md:p-3 text-[var(--text-primary)] font-mono placeholder:text-[var(--text-secondary)]/50 focus:outline-none focus:border-neon-red uppercase text-xs md:text-sm mb-1 md:mb-2"
          />
          
          <input 
            type="password"
            placeholder="ENTER_PASSWORD"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-transparent border-b border-neon-red/50 p-2 md:p-3 text-[var(--text-primary)] font-mono placeholder:text-[var(--text-secondary)]/50 focus:outline-none focus:border-neon-red uppercase text-xs md:text-sm mb-3 md:mb-6"
          />

          {mode === 'login' ? (
            <div className="space-y-2 md:space-y-3">
              <button 
                onClick={handleManualLogin}
                className="w-full border-2 border-neon-red bg-neon-red/10 text-[var(--text-primary)] font-black py-2 md:py-4 flex items-center justify-center space-x-2 shadow-[0_0_20px_rgba(255,0,60,0)] hover:bg-neon-red hover:text-[var(--bg-primary)] transition-all active:scale-95 group"
              >
                <LogIn size={14} className="md:w-[18px] md:h-[18px] group-hover:translate-x-1 transition-transform" />
                <span className="uppercase text-[10px] md:text-xs tracking-widest md:tracking-[0.3em]">SECURE_JACK_IN</span>
              </button>
              
              <button 
                onClick={loginWithGoogle}
                className="w-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)] font-black py-2 md:py-3 flex items-center justify-center space-x-2 hover:bg-[var(--border-primary)] transition-all active:scale-95 group"
              >
                <span className="uppercase text-[9px] md:text-[10px] tracking-widest">CONTINUE_WITH_GOOGLE</span>
              </button>
              
              {isBiometricSupported && (
                <button 
                  onClick={() => handleBiometricLogin(false)}
                  className="w-full border border-dashed border-[var(--text-secondary)] bg-transparent text-[var(--text-secondary)] font-black py-2 md:py-3 flex items-center justify-center space-x-2 hover:border-neon-red hover:text-neon-red transition-all active:scale-95"
                >
                  <Fingerprint size={14} className="md:w-4 md:h-4" />
                  <span className="uppercase text-[9px] md:text-[10px] tracking-widest">BIOMETRIC_JACK_IN</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 md:space-y-3">
              <button 
                onClick={handleManualRegister}
                className="w-full border-2 border-neon-red bg-neon-red/10 text-[var(--text-primary)] font-black py-2 md:py-4 flex items-center justify-center space-x-2 hover:bg-neon-red hover:text-[var(--bg-primary)] transition-all active:scale-95 group"
              >
                <UserPlus size={14} className="md:w-[18px] md:h-[18px]" />
                <span className="uppercase text-[10px] md:text-xs tracking-widest md:tracking-[0.3em]">REGISTER_ACCOUNT</span>
              </button>

              <button 
                onClick={loginWithGoogle}
                className="w-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)] font-black py-2 md:py-3 flex items-center justify-center space-x-2 hover:bg-[var(--border-primary)] transition-all active:scale-95 group"
              >
                <span className="uppercase text-[9px] md:text-[10px] tracking-widest">SIGN_UP_WITH_GOOGLE</span>
              </button>
              
              {isBiometricSupported && (
                <button 
                  onClick={handleBiometricRegister}
                  className="w-full border border-dashed border-[var(--text-secondary)] bg-transparent text-[var(--text-secondary)] font-black py-2 md:py-4 flex items-center justify-center space-x-2 hover:border-neon-red hover:text-neon-red transition-all active:scale-95 mt-2 md:mt-4"
                >
                  <Fingerprint size={14} className="md:w-4 md:h-4" />
                  <span className="uppercase text-[9px] md:text-[10px] tracking-widest">SETUP_BIOMETRIC_JACK</span>
                </button>
              )}
            </div>
          )}
        </div>
        
        <div className="mt-4 md:mt-12 pt-4 md:pt-8 border-t border-[var(--border-primary)] opacity-50">
          <div className="flex justify-between items-center text-[8px] font-mono text-[var(--text-secondary)] uppercase tracking-tighter">
             <span>Ver: 3.4.2-RC1</span>
             <span className="flex gap-1">
                <div className="w-1 h-1 bg-neon-red animate-pulse" />
                <span>LINK_ESTABLISHED</span>
             </span>
          </div>
        </div>
      </motion.div>
      
      {/* Footer Branding */}
      <div className="mt-4 md:mt-12 flex flex-col md:flex-row items-center space-y-3 md:space-y-0 md:space-x-8 text-[var(--text-secondary)] font-mono text-[9px] uppercase tracking-widest md:tracking-[0.5em] italic z-30">
        <button 
          onClick={() => window.open('https://legal.grstudios.shop/mediastore', '_blank')}
          className="hover:text-neon-red transition-colors uppercase"
        >
          Support
        </button>
      </div>
      
      <div className="absolute bottom-0 w-full h-[2px] bg-gradient-to-r from-transparent via-neon-red/65 to-transparent" />
    </div>
  );
};


