import { translate } from '../i18n/language';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { UserAvatar } from '../components/UserAvatar';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Notifications } from '../components/Notifications';
import { DocumentSearch } from '../components/DocumentSearch';
import logo from '../assets/vitalis-logo.png';
import accountIcon from '../assets/figma/imgContainer18.svg';

export function PublicLayout() {
  const { user, busy, logout, logoutError } = useAuth();
  const isLogin = useLocation().pathname === '/login';
  const labels = { patient: translate("Paciente"), professional: translate("Profesional"), admin: translate("Administrador") };
  return <>
    <a className="skip-link" href="#contenido">{translate("Saltar al contenido")}</a>
    <header className={`site-header${isLogin ? ' login-header' : ''}`}><div className="header-inner">
      <Link to="/" className="brand" aria-label={translate("vitaLis, inicio")}><img src={logo} alt={isLogin ? '' : 'vitaLis'} />{isLogin && <span>vitaLis</span>}</Link>
      <nav aria-label={translate("Navegación principal")} className="main-nav"><Link to="/#servicios">{translate("Servicios")}</Link><Link to="/#privacidad">{translate("Privacidad")}</Link></nav>
      <div className="header-tools"><LanguageSwitch />
        {user?.role === 'patient' && <DocumentSearch key={user.id} user={user} />}
        {user ? <>
          <Notifications key={user.id} userId={user.id} />
          <details className="account-menu"><summary aria-label={`${translate("Cuenta de")} ${user.name}`}><UserAvatar name={user.name} photoUrl={user.photo_url} fallbackIcon={accountIcon} /></summary>
            <div className="account-panel"><strong>{user.name}</strong><span>{labels[user.role]}</span>
              <p className="field-help">{translate("Se cerrará esta sesión. Las demás sesiones seguirán abiertas.")}</p>
              {logoutError && <p role="alert" className="error-state">{logoutError}</p>}
              <button className="text-button" disabled={busy} onClick={() => { void logout(); }}>{busy ? translate("Cerrando sesión…") : translate("Cerrar sesión")}</button></div>
          </details>
        </> : !isLogin && <Link className="button header-login" to="/login">{translate("Iniciar sesión")}</Link>}
      </div>
    </div></header>
    <Outlet />
    <footer className="site-footer"><Link className="footer-brand" to="/">vitaLis<span>{translate("Tu salud, mejor comprendida.")}</span></Link>
      <a href="/#privacidad">{translate("Privacidad y acceso a tus datos")}</a></footer>
  </>;
}
