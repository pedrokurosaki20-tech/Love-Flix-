import React, { useEffect, useState } from 'react';
import {
  Mail,
  Lock,
  User,
  Phone,
  Eye,
  EyeOff,
  Play,
  UserPlus,
  CheckCircle2,
  ChevronLeft,
  Check,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import { useUserData } from '../context/UserDataContext';
import { LoveflixWordmark } from './LoveflixWordmark';
import loginCinemaBg from '../assets/images/login_cinema_bg_1796554340776.jpg';
import loginCinemaWide from '../assets/images/login_cinema_wide_1796554340250.jpg';

interface AuthCardProps {
  initialMode?: 'login' | 'register';
  onSuccess?: () => void;
  className?: string;
  isCompactModal?: boolean;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'recovery';

const REMEMBERED_LOGIN_KEY = 'loveflix_remembered_login_v1';

function readRememberedLogin(): string {
  try {
    return localStorage.getItem(REMEMBERED_LOGIN_KEY) || '';
  } catch {
    return '';
  }
}

export const AuthCard: React.FC<AuthCardProps> = ({
  initialMode = 'login',
  onSuccess,
  className = '',
  isCompactModal = false,
}) => {
  const {
    login,
    register,
    resendConfirmationEmail,
    requestPasswordReset,
    completePasswordRecovery,
    isPasswordRecovery,
    authRedirectNotice,
    clearAuthRedirectNotice,
  } = useUserData();

  const initialRemembered = readRememberedLogin();
  const [mode, setMode] = useState<AuthMode>(
    isPasswordRecovery ? 'recovery' : initialMode
  );
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Email confirmation resend state
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState('');
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState(initialRemembered);
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(Boolean(initialRemembered));
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  // Forgot & recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  useEffect(() => {
    if (isPasswordRecovery) {
      setMode('recovery');
      setErrorMsg('');
    }
  }, [isPasswordRecovery]);

  useEffect(() => {
    if (!authRedirectNotice) return;
    if (authRedirectNotice.type === 'error') {
      setErrorMsg(authRedirectNotice.text);
      setSuccessMsg('');
    } else {
      setSuccessMsg(authRedirectNotice.text);
      setErrorMsg('');
    }
  }, [authRedirectNotice]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setSuccessMsg('');
    setPendingConfirmationEmail('');
    clearAuthRedirectNotice();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setPendingConfirmationEmail('');
    clearAuthRedirectNotice();

    try {
      if (rememberMe && loginIdentifier.trim()) {
        localStorage.setItem(REMEMBERED_LOGIN_KEY, loginIdentifier.trim());
      } else {
        localStorage.removeItem(REMEMBERED_LOGIN_KEY);
      }
    } catch {
      // ignore storage errors
    }

    setIsSubmitting(true);
    try {
      const res = await login(loginIdentifier, loginPassword);
      if (!res.success) {
        setErrorMsg(res.message || 'Erro ao realizar login.');
        if (res.needsEmailConfirmation && res.email) {
          setPendingConfirmationEmail(res.email);
        }
      } else {
        setSuccessMsg(res.message || 'Login realizado com sucesso!');
        if (res.authenticated !== false && onSuccess) onSuccess();
      }
    } catch {
      setErrorMsg('Não foi possível entrar agora. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setPendingConfirmationEmail('');
    clearAuthRedirectNotice();

    if (regPassword !== regConfirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await register({
        name: regName,
        email: regEmail,
        phone: regPhone,
        password: regPassword,
      });
      if (!res.success) {
        setErrorMsg(res.message || 'Erro ao criar conta.');
      } else {
        setSuccessMsg(res.message || 'Conta criada com sucesso!');
        if (res.needsEmailConfirmation && res.email) {
          setPendingConfirmationEmail(res.email);
          setResendCooldown(30);
        }
        if (res.authenticated !== false && onSuccess) onSuccess();
      }
    } catch {
      setErrorMsg('Não foi possível criar a conta agora. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!pendingConfirmationEmail || isResendingEmail || resendCooldown > 0) return;
    setErrorMsg('');
    setIsResendingEmail(true);
    try {
      const res = await resendConfirmationEmail(pendingConfirmationEmail);
      if (!res.success) {
        setErrorMsg(res.message || 'Não foi possível reenviar o e-mail.');
      } else {
        setSuccessMsg(res.message || 'Link de confirmação reenviado!');
        setResendCooldown(60);
      }
    } finally {
      setIsResendingEmail(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthRedirectNotice();
    setIsSubmitting(true);
    try {
      const res = await requestPasswordReset(forgotEmail);
      if (!res.success) {
        setErrorMsg(res.message || 'Não foi possível enviar o link de recuperação.');
      } else {
        setSuccessMsg(res.message || 'Link de recuperação enviado.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthRedirectNotice();

    if (recoveryPassword !== recoveryConfirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await completePasswordRecovery(recoveryPassword);
      if (!res.success) {
        setErrorMsg(res.message || 'Não foi possível redefinir sua senha.');
      } else {
        setSuccessMsg(res.message || 'Senha redefinida com sucesso!');
        if (onSuccess) onSuccess();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const pillInputWrapClass =
    'relative flex h-[48px] sm:h-[50px] items-center rounded-full border border-[#8D1219]/90 bg-[#080506]/85 px-4 shadow-[inset_0_1px_0_rgba(255,90,95,0.12)] transition-all focus-within:border-[#FF1E32] focus-within:shadow-[0_0_18px_rgba(229,9,20,0.28)]';

  const pillInputClass =
    'w-full bg-transparent pl-3 pr-2 text-[14px] sm:text-[15px] text-white placeholder:text-[#727275] focus:outline-none';

  const primaryGlossyBtnClass =
    'flex h-[48px] sm:h-[50px] w-full items-center justify-center gap-2.5 rounded-full border border-[#FF4F5A]/55 bg-gradient-to-b from-[#EE1220] via-[#C60510] to-[#87030A] font-bold text-[15px] sm:text-[16px] text-white shadow-[0_0_24px_rgba(229,9,20,0.42),inset_0_1px_1px_rgba(255,190,195,0.45)] transition-all hover:from-[#FF1E2D] hover:via-[#D90815] hover:to-[#9B040C] active:scale-[0.985] disabled:opacity-60 cursor-pointer';

  const secondaryDarkBtnClass =
    'flex h-[48px] sm:h-[50px] w-full items-center justify-center gap-2.5 rounded-full border border-[#8D1219]/95 bg-[#120607]/85 font-semibold text-[15px] sm:text-[16px] text-white shadow-[inset_0_1px_0_rgba(255,95,100,0.18)] transition-all hover:bg-[#1E080A] hover:border-[#C81822] active:scale-[0.985] cursor-pointer';

  const showTopBackChevron = mode === 'register' || mode === 'forgot';

  const formContent = (
    <div className="relative z-10 w-full max-w-[360px] sm:max-w-[380px] mx-auto">
      {/* Cabeçalho com logo estilizado igual ao mockup */}
      <div className="text-left select-none">
        <p className="font-display text-[23px] sm:text-[26px] font-bold tracking-tight text-[#DFDFE2] leading-tight">
          {mode === 'login'
            ? 'Bem-vindo ao'
            : mode === 'register'
            ? 'Criar sua conta'
            : mode === 'forgot'
            ? 'Recuperar acesso'
            : 'Redefinir senha'}
        </p>

        <div className="-ml-1.5 mt-0.5">
          <LoveflixWordmark className="w-[244px] sm:w-[272px] h-auto" />
        </div>

        <p className="mt-2.5 text-[14px] sm:text-[15px] font-normal leading-[1.35] text-[#D4D4D8] max-w-[310px]">
          {mode === 'login' ? (
            <>
              Sua plataforma de filmes,
              <br />
              séries e muito mais! <span aria-hidden="true">🍿</span>
            </>
          ) : mode === 'register' ? (
            <>
              Junte-se à nossa plataforma
              <br />e aproveite o melhor do entretenimento! <span aria-hidden="true">🍿</span>
            </>
          ) : mode === 'forgot' ? (
            'Informe seu e-mail cadastrado para receber o link de redefinição.'
          ) : (
            'Defina sua nova senha para voltar a assistir na plataforma.'
          )}
        </p>
      </div>

      {/* Mensagens de erro / sucesso */}
      {errorMsg && (
        <div className="mt-4 rounded-2xl border border-red-500/35 bg-red-500/15 px-3.5 py-2.5 text-center text-xs font-medium leading-relaxed text-[#FF5A67] animate-fade-in">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="mt-4 flex items-start justify-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-center text-xs font-medium leading-relaxed text-emerald-300 animate-fade-in">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Reenvio de e-mail de confirmação */}
      {pendingConfirmationEmail && (
        <div className="mt-4 space-y-2.5 rounded-2xl border border-white/12 bg-white/[0.05] p-3.5 text-center animate-fade-in">
          <p className="text-[11px] text-white/75">
            Não recebeu o e-mail para{' '}
            <span className="font-semibold text-white">{pendingConfirmationEmail}</span>?
          </p>
          <button
            type="button"
            disabled={isResendingEmail || resendCooldown > 0}
            onClick={() => void handleResendConfirmation()}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isResendingEmail ? 'animate-spin' : ''}`} />
            <span>
              {isResendingEmail
                ? 'Reenviando...'
                : resendCooldown > 0
                ? `Reenviar em ${resendCooldown}s`
                : 'Reenviar e-mail de confirmação'}
            </span>
          </button>
        </div>
      )}

      {/* Formulário: ENTRAR */}
      {mode === 'login' && (
        <form onSubmit={handleLoginSubmit} className="mt-6 sm:mt-7 space-y-3.5">
          <div className={pillInputWrapClass}>
            <User className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type="text"
              inputMode="email"
              required
              autoComplete="username"
              value={loginIdentifier}
              onChange={(e) => setLoginIdentifier(e.target.value)}
              placeholder="Usuário ou E-mail"
              className={pillInputClass}
            />
          </div>

          <div className={pillInputWrapClass}>
            <Lock className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type={showLoginPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Senha"
              className={pillInputClass}
            />
            <button
              type="button"
              onClick={() => setShowLoginPassword((prev) => !prev)}
              aria-label={showLoginPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="shrink-0 p-1 text-white/55 transition-colors hover:text-white cursor-pointer"
            >
              {showLoginPassword ? (
                <Eye className="h-[18px] w-[18px]" />
              ) : (
                <EyeOff className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[13px]">
            <button
              type="button"
              role="checkbox"
              aria-checked={rememberMe}
              onClick={() => setRememberMe((prev) => !prev)}
              className="inline-flex items-center gap-2.5 text-[#DEDEDE] transition-colors hover:text-white cursor-pointer"
            >
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors ${
                  rememberMe
                    ? 'border-[#E50914] bg-[#E50914] text-white'
                    : 'border-[#A2161E] bg-transparent'
                }`}
              >
                {rememberMe && <Check className="h-3 w-3 stroke-[3]" />}
              </span>
              <span>Lembrar de mim</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setForgotEmail(loginIdentifier.includes('@') ? loginIdentifier : '');
                switchMode('forgot');
              }}
              className="font-medium text-[#E50914] transition-colors hover:text-[#FF3848] cursor-pointer"
            >
              Esqueceu sua senha?
            </button>
          </div>

          <div className="pt-5 space-y-3">
            <button type="submit" disabled={isSubmitting} className={primaryGlossyBtnClass}>
              <Play className="h-4 w-4 fill-white text-white" />
              <span>{isSubmitting ? 'Entrando...' : 'Entrar'}</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('register')}
              className={secondaryDarkBtnClass}
            >
              <UserPlus className="h-4 w-4 text-white" />
              <span>Criar Conta</span>
            </button>
          </div>
        </form>
      )}

      {/* Formulário: CRIAR CONTA */}
      {mode === 'register' && (
        <form onSubmit={handleRegisterSubmit} className="mt-6 space-y-3">
          <div className={pillInputWrapClass}>
            <User className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type="text"
              required
              autoComplete="name"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="Nome"
              className={pillInputClass}
            />
          </div>

          <div className={pillInputWrapClass}>
            <Mail className="h-[18px] w-[18px] shrink-0 text-white" />
            <input
              type="email"
              required
              autoComplete="email"
              value={regEmail}
              onChange={(e) => setRegEmail(e.target.value)}
              placeholder="E-mail"
              className={pillInputClass}
            />
          </div>

          <div className={pillInputWrapClass}>
            <Phone className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type="tel"
              required
              autoComplete="tel"
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              placeholder="Número de Telefone"
              className={pillInputClass}
            />
          </div>

          <div className={pillInputWrapClass}>
            <Lock className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type={showRegPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={regPassword}
              onChange={(e) => setRegPassword(e.target.value)}
              placeholder="Senha"
              className={pillInputClass}
            />
            {regPassword.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRegPassword((prev) => !prev)}
                aria-label={showRegPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="shrink-0 p-1 text-white/55 transition-colors hover:text-white cursor-pointer"
              >
                {showRegPassword ? (
                  <Eye className="h-[18px] w-[18px]" />
                ) : (
                  <EyeOff className="h-[18px] w-[18px]" />
                )}
              </button>
            )}
          </div>

          <div className={pillInputWrapClass}>
            <Lock className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type={showRegConfirmPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={regConfirmPassword}
              onChange={(e) => setRegConfirmPassword(e.target.value)}
              placeholder="Confirmar Senha"
              className={pillInputClass}
            />
            {regConfirmPassword.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRegConfirmPassword((prev) => !prev)}
                aria-label={showRegConfirmPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="shrink-0 p-1 text-white/55 transition-colors hover:text-white cursor-pointer"
              >
                {showRegConfirmPassword ? (
                  <Eye className="h-[18px] w-[18px]" />
                ) : (
                  <EyeOff className="h-[18px] w-[18px]" />
                )}
              </button>
            )}
          </div>

          <div className="pt-3">
            <button type="submit" disabled={isSubmitting} className={primaryGlossyBtnClass}>
              <UserPlus className="h-[18px] w-[18px] text-white" />
              <span>{isSubmitting ? 'Criando Conta...' : 'Criar Conta'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Formulário: ESQUECEU SUA SENHA */}
      {mode === 'forgot' && (
        <form onSubmit={handleForgotSubmit} className="mt-6 space-y-3.5">
          <div className={pillInputWrapClass}>
            <Mail className="h-[18px] w-[18px] shrink-0 text-white" />
            <input
              type="email"
              required
              autoComplete="email"
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="E-mail da conta"
              className={pillInputClass}
            />
          </div>

          <div className="pt-2 space-y-3">
            <button type="submit" disabled={isSubmitting} className={primaryGlossyBtnClass}>
              <KeyRound className="h-4 w-4 text-white" />
              <span>{isSubmitting ? 'Enviando...' : 'Enviar link de recuperação'}</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className={secondaryDarkBtnClass}
            >
              <ChevronLeft className="h-4 w-4 text-white" />
              <span>Voltar ao Login</span>
            </button>
          </div>
        </form>
      )}

      {/* Formulário: REDEFINIR SENHA */}
      {mode === 'recovery' && (
        <form onSubmit={handleRecoverySubmit} className="mt-6 space-y-3.5">
          <div className={pillInputWrapClass}>
            <Lock className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type={showRecoveryPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={recoveryPassword}
              onChange={(e) => setRecoveryPassword(e.target.value)}
              placeholder="Nova senha (mín. 6)"
              className={pillInputClass}
            />
            <button
              type="button"
              onClick={() => setShowRecoveryPassword((prev) => !prev)}
              aria-label={showRecoveryPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="shrink-0 p-1 text-white/55 transition-colors hover:text-white cursor-pointer"
            >
              {showRecoveryPassword ? (
                <Eye className="h-[18px] w-[18px]" />
              ) : (
                <EyeOff className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>

          <div className={pillInputWrapClass}>
            <Lock className="h-[18px] w-[18px] shrink-0 fill-white text-white" />
            <input
              type={showRecoveryPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={recoveryConfirmPassword}
              onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
              placeholder="Confirmar nova senha"
              className={pillInputClass}
            />
          </div>

          <div className="pt-2">
            <button type="submit" disabled={isSubmitting} className={primaryGlossyBtnClass}>
              <span>{isSubmitting ? 'Salvando...' : 'Salvar nova senha'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (isCompactModal) {
    return (
      <div className={`relative w-full overflow-hidden rounded-3xl border border-[#8D1219]/60 bg-[#050405] p-6 sm:p-7 shadow-[0_24px_75px_rgba(0,0,0,0.95)] ${className}`}>
        <img
          src={loginCinemaBg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none select-none absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-black/70 to-black/90"
        />
        {showTopBackChevron && (
          <button
            type="button"
            onClick={() => switchMode('login')}
            aria-label="Voltar"
            className="relative z-20 mb-2 inline-flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        {formContent}
      </div>
    );
  }

  return (
    <div
      className={`relative min-h-[100dvh] w-full overflow-hidden bg-[#050405] text-white flex flex-col justify-center px-7 sm:px-10 py-14 ${className}`}
    >
      {/* Atmosfera de cinema para mobile (9:16) e desktop (16:9) */}
      <img
        src={loginCinemaBg}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none select-none fixed inset-0 h-full w-full object-cover md:hidden"
      />
      <img
        src={loginCinemaWide}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none select-none fixed inset-0 hidden h-full w-full object-cover md:block"
      />

      {/* Scrims sutis de legibilidade preservando rolos de filme, claquete e pipoca */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-r from-[#050405]/90 via-[#050405]/55 to-[#050405]/25"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#050405]/30 via-[#050405]/45 to-[#050405]/85"
      />

      {/* Botão voltar minimalista no topo esquerdo da tela de Cadastro / Recuperação */}
      {showTopBackChevron && (
        <button
          type="button"
          onClick={() => switchMode('login')}
          aria-label="Voltar para login"
          className="fixed left-4 top-[max(1.25rem,env(safe-area-inset-top))] z-30 flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:scale-95 cursor-pointer"
        >
          <ChevronLeft className="h-7 w-7 stroke-[2]" />
        </button>
      )}

      {/* Área central/esquerda alinhada conforme composição do cinema */}
      <div className="relative z-10 w-full max-w-5xl mx-auto md:grid md:grid-cols-12 md:items-center">
        <div className="md:col-span-6 lg:col-span-5">{formContent}</div>
      </div>
    </div>
  );
};
