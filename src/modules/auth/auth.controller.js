import { confirmPasswordReset, loginUser, logoutUser, refreshSession, registerUser, requestPasswordReset } from './auth.service.js';

export async function register(req, res, next) {
  try {
    const result = await registerUser(req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const result = await loginUser(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const result = await refreshSession(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const result = await logoutUser(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const result = await requestPasswordReset(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function confirmResetPassword(req, res, next) {
  try {
    const result = await confirmPasswordReset(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
