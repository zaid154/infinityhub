import React, { createContext, useContext, useState, useEffect } from 'react';
import api, { cachedGet } from '../services/api';
import toast from 'react-hot-toast';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Purge any legacy client-side token remnants in favor of HttpOnly server session cookies
    localStorage.removeItem('technova_token');
    localStorage.removeItem('technova_user');

    const loadUser = async () => {
      try {
        const res = await cachedGet('/auth/session', {}, 10_000);
        if (res.data.success && res.data.authenticated && res.data.user) {
          setUser(res.data.user);
        } else {
          setUser(null);
        }
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    };

    loadUser();
  }, []);

  const login = async (email, password) => {
    try {
      const res = await api.post('/auth/login', { email, password });
      if (res.data.success) {
        setUser(res.data.user);
        toast.success(`Welcome back, ${res.data.user.name}!`);
        return { success: true, user: res.data.user };
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Login failed. Please check credentials.';
      const isUnverified = !!err.response?.data?.isUnverified;
      toast.dismiss();
      if (!isUnverified) {
        toast.error(message, { id: 'auth-login-error' });
      }
      return {
        success: false,
        message,
        isUnverified,
        email: err.response?.data?.email || email
      };
    }
  };

  const sendRegisterOtp = async (userData) => {
    try {
      const res = await api.post('/auth/send-register-otp', userData);
      if (res.data.success) {
        toast.dismiss();
        toast.success(res.data.message || 'Verification code sent to your email!', { id: 'send-otp-success' });
        return { success: true, message: res.data.message, email: res.data.email || userData.email };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Failed to send verification code.';
      toast.dismiss();
      toast.error(message, { id: 'send-otp-error' });
      return { success: false, message };
    }
  };

  const verifyRegisterOtp = async (email, otp) => {
    try {
      const res = await api.post('/auth/verify-register-otp', { email, otp });
      if (res.data.success) {
        if (res.data.user) {
          setUser(res.data.user);
        }
        toast.dismiss();
        toast.success(res.data.message || 'Corporate account activated successfully!', { id: 'verify-otp-success' });
        return { success: true, user: res.data.user };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Verification failed.';
      toast.dismiss();
      toast.error(message, { id: 'verify-otp-error' });
      return { success: false, message };
    }
  };

  const sendResetOtp = async (email) => {
    try {
      const res = await api.post('/auth/send-reset-otp', { email });
      if (res.data.success) {
        toast.dismiss();
        toast.success(res.data.message || 'Password reset code dispatched.', { id: 'send-reset-success' });
        return { success: true, message: res.data.message };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Failed to send reset code.';
      toast.dismiss();
      toast.error(message, { id: 'send-reset-error' });
      return { success: false, message };
    }
  };

  const verifyResetOtp = async ({ email, otp, magicToken, newPassword }) => {
    try {
      const res = await api.post('/auth/verify-reset-otp', { email, otp, magicToken, newPassword });
      if (res.data.success) {
        toast.dismiss();
        toast.success(res.data.message || 'Password reset successfully! Please sign in.', { id: 'verify-reset-success' });
        return { success: true, message: res.data.message };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Failed to update password.';
      toast.dismiss();
      toast.error(message, { id: 'verify-reset-error' });
      return { success: false, message };
    }
  };

  const magicVerify = async (email, token) => {
    try {
      const res = await api.post('/auth/magic-verify', { email, token });
      if (res.data.success) {
        if (res.data.user) {
          setUser(res.data.user);
        }
        return { success: true, ...res.data };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Verification link is invalid or expired.';
      return { success: false, message };
    }
  };

  const register = async (userData) => {
    return sendRegisterOtp(userData);
  };

  const resendVerification = async (email) => {
    try {
      const res = await api.post('/auth/resend-verification', { email });
      if (res.data.success) {
        toast.dismiss();
        toast.success(res.data.message || 'Verification code sent to your email!', { id: 'resend-otp-success' });
        return { success: true, message: res.data.message };
      }
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error || 'Failed to resend verification code.';
      toast.dismiss();
      toast.error(message, { id: 'resend-otp-error' });
      return { success: false, message };
    }
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    localStorage.removeItem('technova_token');
    localStorage.removeItem('technova_user');
    setUser(null);
    toast.success('Logged out successfully');
  };

  const updateProfile = async (profileData) => {
    try {
      const res = await api.put('/auth/profile', profileData);
      if (res.data.success) {
        setUser(res.data.user);
        toast.success('Profile updated successfully');
        return { success: true };
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Failed to update profile.';
      toast.error(message);
      return { success: false, message };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: !!user,
        isAdmin: user?.role === 'admin',
        login,
        register,
        sendRegisterOtp,
        verifyRegisterOtp,
        sendResetOtp,
        verifyResetOtp,
        magicVerify,
        resendVerification,
        logout,
        updateProfile
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
