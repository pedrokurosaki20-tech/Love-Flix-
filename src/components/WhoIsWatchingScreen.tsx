import React, { useState, useRef } from 'react';
import {
  Plus,
  Edit3,
  X,
  Trash2,
  Check,
  LogOut,
  Camera,
  AlertTriangle,
  User,
  Settings,
  ChevronRight,
  Crown,
} from 'lucide-react';
import { useUserData } from '../context/UserDataContext';
import { useNavigation } from '../context/NavigationContext';
import { LOVEFLIX_PRESET_AVATARS } from '../utils/avatars';
import type { UserProfileConfig } from '../context/UserDataContext';
import { LoveflixWordmark } from './LoveflixWordmark';
import profilesCinemaBg from '../assets/images/profiles_cinema_bg_1796592429801.jpg';
import loginCinemaWide from '../assets/images/login_cinema_wide_1796554340250.jpg';

export const WhoIsWatchingScreen: React.FC = () => {
  const {
    accountProfiles,
    selectProfile,
    createAccountProfile,
    updateAccountProfile,
    deleteAccountProfile,
    logout,
    currentAccount,
  } = useUserData();

  const { navigateToPage } = useNavigation();

  const [isManaging, setIsManaging] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingProfile, setEditingProfile] = useState<UserProfileConfig | null>(null);
  const [profileNameInput, setProfileNameInput] = useState<string>('');
  const [selectedAvatarSrc, setSelectedAvatarSrc] = useState<string>(LOVEFLIX_PRESET_AVATARS[0].src);
  const [modalError, setModalError] = useState<string>('');

  // Confirmação de exclusão
  const [profileToDelete, setProfileToDelete] = useState<UserProfileConfig | null>(null);

  // Upload de imagem da galeria
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleOpenCreate = () => {
    if (accountProfiles.length >= 4) return;
    setModalError('');
    setProfileNameInput('');
    // Escolhe avatar padrão sugerido de acordo com a quantidade atual
    const nextAvatar = LOVEFLIX_PRESET_AVATARS[accountProfiles.length % LOVEFLIX_PRESET_AVATARS.length].src;
    setSelectedAvatarSrc(nextAvatar);
    setEditingProfile(null);
    setModalMode('create');
  };

  const handleOpenEdit = (profile: UserProfileConfig) => {
    setModalError('');
    setEditingProfile(profile);
    setProfileNameInput(profile.name);
    setSelectedAvatarSrc(profile.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src);
    setModalMode('edit');
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    const cleanName = profileNameInput.trim();
    if (!cleanName) {
      setModalError('Digite um nome para o perfil.');
      return;
    }

    if (modalMode === 'create') {
      const res = createAccountProfile(cleanName, selectedAvatarSrc);
      if (!res.success) {
        setModalError(res.message || 'Erro ao criar perfil.');
        return;
      }
      setModalMode(null);
    } else if (modalMode === 'edit' && editingProfile) {
      const res = updateAccountProfile(editingProfile.id, {
        name: cleanName,
        avatarSrc: selectedAvatarSrc,
      });
      if (!res.success) {
        setModalError(res.message || 'Erro ao atualizar perfil.');
        return;
      }
      setModalMode(null);
      setEditingProfile(null);
    }
  };

  const handleConfirmDelete = () => {
    if (!profileToDelete) return;
    const res = deleteAccountProfile(profileToDelete.id);
    if (!res.success) {
      setModalError(res.message || 'Não foi possível excluir o perfil.');
      return;
    }
    setProfileToDelete(null);
    setModalMode(null);
    setEditingProfile(null);
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setModalError('Selecione um arquivo de imagem válido.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;

      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 160;
          const maxSide = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
          if (!maxSide) {
            setSelectedAvatarSrc(rawDataUrl);
            return;
          }
          const scale = Math.min(1, maxDim / maxSide);
          const targetW = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
          const targetH = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setSelectedAvatarSrc(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          setSelectedAvatarSrc(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
        } catch {
          setSelectedAvatarSrc(rawDataUrl);
        }
      };
      img.onerror = () => {
        setSelectedAvatarSrc(rawDataUrl);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleProfileClick = (profile: UserProfileConfig) => {
    if (isManaging) {
      handleOpenEdit(profile);
    } else {
      selectProfile(profile.id);
      navigateToPage('home');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#050505] text-white flex flex-col justify-between items-center px-4 sm:px-6 py-4 sm:py-6 relative overflow-hidden select-none">
      {/* Plano de fundo cinematográfico (mobile portrait & desktop wide) */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <img
          src={profilesCinemaBg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="md:hidden w-full h-full object-cover object-center opacity-85"
        />
        <img
          src={loginCinemaWide}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="hidden md:block w-full h-full object-cover object-center opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#050505]/70 via-[#050505]/45 to-[#050505]/90" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(5,5,5,0.22)_0%,rgba(5,5,5,0.86)_100%)]" />
        <div className="absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[380px] sm:w-[540px] h-[280px] bg-[#E50914]/12 rounded-full blur-[120px]" />
      </div>

      {/* Topo: Logo Loveflix à esquerda + botão de engrenagem à direita */}
      <header className="relative z-10 w-full max-w-5xl mx-auto flex items-center justify-between pt-1 sm:pt-2">
        <div className="flex items-center">
          <LoveflixWordmark className="w-[150px] sm:w-[180px] h-auto" />
        </div>

        <button
          type="button"
          onClick={() => setIsManaging((prev) => !prev)}
          aria-label={isManaging ? 'Concluir gerenciamento de perfis' : 'Gerenciar perfis'}
          className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
            isManaging
              ? 'bg-[#E50914] border border-[#FF5864] text-white shadow-[0_0_20px_rgba(229,9,20,0.55)]'
              : 'bg-[#120709]/85 border border-[#E50914]/70 text-white hover:border-[#FF253A] hover:bg-[#1E0A0D] shadow-[0_0_16px_rgba(229,9,20,0.26)]'
          }`}
        >
          {isManaging ? <Check className="w-5 h-5" /> : <Settings className="w-5 h-5" />}
        </button>
      </header>

      {/* Centro: Tela Quem está assistindo? */}
      <main className="relative z-10 w-full max-w-2xl mx-auto my-auto flex flex-col items-center text-center py-6 sm:py-8">
        {/* Título e Subtítulo */}
        <div className="mb-8 sm:mb-10 space-y-2.5 animate-fade-in">
          <h1 className="font-display text-[32px] sm:text-5xl font-extrabold leading-[1.08] tracking-tight text-white">
            {isManaging ? (
              <>
                Gerenciar
                <br />
                <span className="text-[#E50914]">perfis</span>
              </>
            ) : (
              <>
                Quem está
                <br />
                <span className="text-[#E50914]">assistindo?</span>
              </>
            )}
          </h1>
          <p className="text-[13px] sm:text-sm text-[#CFCFD4] max-w-md mx-auto font-normal">
            {isManaging ? (
              <>
                Selecione um perfil para <span className="text-[#FF3848] font-semibold">editar</span>
              </>
            ) : (
              <>
                Escolha seu perfil para <span className="text-[#FF3848] font-semibold">continuar</span>
              </>
            )}
          </p>
        </div>

        {/* Perfis + Adicionar Perfil */}
        <div className="flex flex-wrap items-start justify-center gap-5 sm:gap-7 w-full max-w-2xl px-2">
          {accountProfiles.map((p) => {
            return (
              <div
                key={p.id}
                className="flex flex-col items-center group cursor-pointer w-[124px] sm:w-[144px]"
              >
                <button
                  type="button"
                  onClick={() => handleProfileClick(p)}
                  className="relative w-[124px] h-[124px] sm:w-[144px] sm:h-[144px] rounded-[22px] overflow-hidden bg-[#140A0C] border-[1.5px] border-[#FF253A]/85 group-hover:border-[#FF5263] shadow-[0_0_26px_rgba(229,9,20,0.44),inset_0_0_16px_rgba(229,9,20,0.14)] group-hover:shadow-[0_0_34px_rgba(229,9,20,0.65)] transition-all duration-200 group-hover:scale-[1.04] focus:outline-none focus:ring-2 focus:ring-[#E50914] cursor-pointer"
                  aria-label={`Selecionar perfil ${p.name}`}
                >
                  <img
                    src={p.avatarSrc && p.avatarSrc.trim() ? p.avatarSrc : LOVEFLIX_PRESET_AVATARS[0].src}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = LOVEFLIX_PRESET_AVATARS[0].src;
                    }}
                  />

                  {/* Sutil brilho interno na borda */}
                  <div className="absolute inset-0 rounded-[22px] ring-1 ring-inset ring-white/10 pointer-events-none" />

                  {/* Coroa dourada do perfil principal */}
                  {p.isPrimary && !isManaging && (
                    <div
                      className="absolute top-2.5 right-2.5 pointer-events-none drop-shadow-[0_2px_6px_rgba(245,184,46,0.55)]"
                      aria-hidden="true"
                    >
                      <Crown className="w-[18px] h-[18px] text-[#F5B82E] fill-[#F5B82E]" />
                    </div>
                  )}

                  {/* Overlay do Modo Gerenciamento com ícone de lápis */}
                  {isManaging && (
                    <div className="absolute inset-0 bg-black/65 backdrop-blur-[1px] flex items-center justify-center transition-all group-hover:bg-black/45">
                      <div className="w-10 h-10 rounded-full bg-black/85 border border-[#FF253A]/80 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Edit3 className="w-5 h-5 text-white" />
                      </div>
                    </div>
                  )}
                </button>

                {/* Nome do Perfil */}
                <span className="mt-3 text-[15px] sm:text-base font-bold text-white group-hover:text-[#FF4D5E] transition-colors truncate w-full text-center">
                  {p.name}
                </span>
              </div>
            );
          })}

          {/* Opção de Adicionar Novo Perfil (quando houver menos de 4) */}
          {accountProfiles.length < 4 && (
            <div className="flex flex-col items-center group cursor-pointer w-[124px] sm:w-[144px]">
              <button
                type="button"
                onClick={handleOpenCreate}
                className="w-[124px] h-[124px] sm:w-[144px] sm:h-[144px] rounded-[22px] border border-white/15 hover:border-[#E50914]/65 bg-[#160D0F]/90 hover:bg-[#1F1013] shadow-[0_12px_28px_rgba(0,0,0,0.6)] transition-all duration-200 group-hover:scale-[1.04] flex items-center justify-center text-[#9E9B9D] group-hover:text-white focus:outline-none focus:ring-2 focus:ring-[#E50914] cursor-pointer"
                aria-label="Adicionar novo perfil"
              >
                <Plus className="w-8 h-8 stroke-[2.2] text-[#9E9B9D] group-hover:text-white transition-colors" />
              </button>
              <span className="mt-3 text-[13px] sm:text-sm font-medium text-[#CFCFD4] group-hover:text-white transition-colors leading-tight text-center">
                Adicionar
                <br className="sm:hidden" /> perfil
              </span>
            </div>
          )}
        </div>

        {/* Botão de Alternar Modo: Gerenciar perfis / Concluir */}
        <div className="mt-9 sm:mt-11 w-full flex flex-col items-center gap-3.5">
          {isManaging ? (
            <button
              type="button"
              onClick={() => setIsManaging(false)}
              className="w-full max-w-[300px] h-[50px] rounded-full border border-[#FF4F5A]/55 bg-gradient-to-r from-[#FF1E2D] via-[#D80814] to-[#9E040C] hover:brightness-110 text-white text-[15px] font-bold transition-all shadow-[0_0_24px_rgba(229,9,20,0.42)] active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
            >
              <Check className="w-[18px] h-[18px]" />
              <span>Concluir</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsManaging(true)}
              className="w-full max-w-[300px] h-[50px] rounded-full border border-[#9E161E]/90 bg-[#0D0607]/85 hover:bg-[#1A090C] hover:border-[#FF253A] px-5 text-white text-[15px] font-semibold transition-all shadow-[0_0_22px_rgba(229,9,20,0.2)] active:scale-[0.98] cursor-pointer flex items-center justify-between"
            >
              <span className="w-4 shrink-0" aria-hidden="true" />
              <span className="flex items-center gap-2.5">
                <Settings className="w-[18px] h-[18px] text-white/95" />
                <span>Gerenciar perfis</span>
              </span>
              <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
            </button>
          )}

          {/* Opção discreta de sair da conta principal */}
          <button
            type="button"
            onClick={logout}
            className="text-xs text-[#8C898E] hover:text-[#FF3848] flex items-center gap-1.5 transition-colors cursor-pointer pt-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da conta{currentAccount?.email ? ` (${currentAccount.email})` : ''}</span>
          </button>
        </div>
      </main>

      {/* Rodapé discreto */}
      <footer className="relative z-10 text-center py-1.5 text-[11px] text-white/35 tracking-wider">
        <span>{accountProfiles.length} de 4 perfis ativos</span>
      </footer>

      {/* =========================================================================
          MODAL: CRIAR OU EDITAR PERFIL
          ========================================================================= */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-[#141414] border border-white/15 p-6 sm:p-7 shadow-2xl space-y-6 animate-scale-up max-h-[90vh] overflow-y-auto no-scrollbar">
            {/* Fechar modal */}
            <button
              type="button"
              onClick={() => {
                setModalMode(null);
                setEditingProfile(null);
              }}
              className="absolute right-4 top-4 text-[#777777] hover:text-white transition-colors cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Cabeçalho */}
            <div className="text-center space-y-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                {modalMode === 'create' ? 'Adicionar Perfil' : 'Editar Perfil'}
              </h2>
              <p className="text-xs text-[#A1A1A1]">
                {modalMode === 'create'
                  ? 'Crie um perfil para outra pessoa da sua casa com histórico e listas próprias.'
                  : 'Atualize o nome e o avatar exclusivo deste perfil.'}
              </p>
            </div>

            {/* Mensagem de Erro */}
            {modalError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-[#FF4757] text-xs font-medium text-center animate-fade-in">
                {modalError}
              </div>
            )}

            <form onSubmit={handleSaveModal} className="space-y-6">
              {/* Preview e Seleção de Avatar */}
              <div className="flex flex-col items-center space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleImageFileChange}
                />

                <div className="relative group">
                  <div className="w-24 h-24 rounded-2xl overflow-hidden bg-[#222222] border-2 border-[#E50914] shadow-xl flex items-center justify-center">
                    <img
                      src={selectedAvatarSrc && selectedAvatarSrc.trim() ? selectedAvatarSrc : LOVEFLIX_PRESET_AVATARS[0].src}
                      alt="Avatar selecionado"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-white text-black hover:bg-white/90 shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
                    title="Escolher foto da galeria do aparelho"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-[11px] text-[#888888]">
                  Escolha um avatar temático abaixo ou toque na câmera para enviar da galeria:
                </p>

                {/* Grid de opções de avatares temáticos */}
                <div className="grid grid-cols-4 gap-2.5 pt-1 w-full max-w-xs">
                  {LOVEFLIX_PRESET_AVATARS.map((av) => {
                    const isSelected = selectedAvatarSrc === av.src;
                    return (
                      <button
                        key={av.id}
                        type="button"
                        onClick={() => setSelectedAvatarSrc(av.src)}
                        className={`relative w-14 h-14 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#E50914] scale-105 ring-2 ring-[#E50914]/40 shadow-lg'
                            : 'border-white/10 hover:border-white/40 opacity-70 hover:opacity-100'
                        }`}
                        title={av.name}
                      >
                        <img
                          src={av.src && av.src.trim() ? av.src : LOVEFLIX_PRESET_AVATARS[0].src}
                          alt={av.name}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <div className="absolute inset-0 bg-[#E50914]/20 flex items-center justify-center">
                            <Check className="w-4 h-4 text-white drop-shadow" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Campo: Nome do Perfil */}
              <div className="space-y-1.5 text-left">
                <label className="block text-xs font-medium text-white/90">
                  Nome do perfil
                </label>
                <div className="relative flex items-center">
                  <User className="absolute left-3.5 w-4 h-4 text-[#777777] pointer-events-none" />
                  <input
                    type="text"
                    required
                    maxLength={25}
                    value={profileNameInput}
                    onChange={(e) => setProfileNameInput(e.target.value)}
                    placeholder="Ex: Mateus, Família, Cinema..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1c1c1c] border border-white/12 text-sm text-white placeholder:text-[#666666] focus:outline-none focus:border-[#E50914] focus:ring-1 focus:ring-[#E50914] transition-all"
                  />
                </div>
                <div className="flex justify-between text-[10px] text-[#666666] px-1">
                  <span>Limite de 4 perfis por conta</span>
                  <span>{profileNameInput.length}/25</span>
                </div>
              </div>

              {/* Botões de Ação */}
              <div className="pt-2 flex flex-col gap-2.5">
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-xl bg-[#E50914] hover:bg-[#d00812] text-white text-xs sm:text-sm font-bold transition-all shadow-lg shadow-[#E50914]/25 cursor-pointer active:scale-[0.98]"
                >
                  {modalMode === 'create' ? 'Salvar Perfil' : 'Salvar Alterações'}
                </button>

                {/* Opção de Excluir Perfil (Apenas no modo de edição) */}
                {modalMode === 'edit' && editingProfile && (
                  <button
                    type="button"
                    onClick={() => setProfileToDelete(editingProfile)}
                    disabled={accountProfiles.length <= 1}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                      accountProfiles.length <= 1
                        ? 'opacity-40 cursor-not-allowed bg-white/[0.04] text-[#777777]'
                        : 'border border-red-500/40 text-red-400 hover:bg-red-500/10'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {accountProfiles.length <= 1
                        ? 'Não é possível excluir o único perfil'
                        : 'Excluir este perfil'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setModalMode(null);
                    setEditingProfile(null);
                  }}
                  className="w-full py-2 px-3 text-xs text-[#888888] hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONFIRMAÇÃO DE EXCLUSÃO DE PERFIL
          ========================================================================= */}
      {profileToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="relative w-full max-w-sm rounded-2xl bg-[#141414] border border-white/15 p-6 shadow-2xl space-y-4 text-center animate-scale-up">
            <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 text-[#FF253A] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-white">
                Excluir perfil "{profileToDelete.name}"?
              </h3>
              <p className="text-xs text-[#A1A1A1] mt-1.5 leading-relaxed">
                Todo o histórico de filmes assistidos, favoritos e itens de "Minha Lista" deste perfil serão apagados permanentemente. Esta ação não pode ser desfeita.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setProfileToDelete(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-5 py-2 rounded-xl bg-[#E50914] hover:bg-[#d00812] text-white text-xs font-bold cursor-pointer transition-all shadow-lg shadow-[#E50914]/25"
              >
                Sim, excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
