import { translate } from '../i18n/language';
import { useEffect } from 'react';
import { Navigate, useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BenefitCards } from '../components/BenefitCards';
import { PrivacyBanner } from '../components/PrivacyBanner';
import hero from '../assets/figma/imgHeroVisual.png';
import arrow from '../assets/figma/imgContainer1.svg';
import loginArrow from '../assets/figma/imgContainer2.svg';
import analysisIcon from '../assets/figma/imgContainer.svg';

export function HomePage() {
  const [params] = useSearchParams();
  const mode = params.get('acceso');
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  useEffect(() => {
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }, [location.hash]);
  function open(mode: 'login' | 'patient' | 'professional') { navigate(mode === 'login' ? '/login' : `/register?role=${mode}`); }
  if (mode === 'login') return <Navigate to="/login" replace />;
  if (mode === 'patient' || mode === 'professional') return <Navigate to={`/register?role=${mode}`} replace />;
  return <main id="contenido">
    <section className="hero section-container" aria-labelledby="hero-heading">
      <div className="hero-copy"><span className="eyebrow"><span />{translate("SALUD Y ATENCIÓN CONECTADAS")}</span>
        <h1 id="hero-heading">{translate("Tu salud,")}<br /><span>{translate("mejor comprendida")}<br />{translate("con tecnología.")}</span></h1>
        <p className="hero-description">{translate("vitaLis te ayuda a conocer mejor tu salud y tus hábitos, con evaluaciones orientativas y comunicación con profesionales en un mismo lugar.")}</p>
        <aside className="hero-demo-notice" aria-label={translate("Entorno de demostración")}>
          <p>{translate("El sitio web publicado es un")} <strong>{translate("entorno de demostración")}</strong>. {translate("Todos los usuarios, profesionales, citas, datos de salud y retratos son ficticios (generados por el script de datos de prueba). La plataforma no debe utilizarse con datos personales o de salud reales.")}</p>
          <p>{translate("Además, como el servidor funciona en el plan gratuito de Render, el primer acceso tras un periodo de inactividad suele ser lento mientras se reactivan los servicios. Después funciona con normalidad.")}</p>
        </aside>
        {user ? <div className="signed-in-state"><p>{translate("Hola,")} <strong>{user.name}</strong>.</p><p>{translate("Has iniciado sesión. Puedes consultar tus notificaciones desde la cabecera.")}</p>
          <a className="button primary" href="#servicios">{translate("Conocer los servicios")}</a></div>
          : <><div className="hero-actions"><button className="button primary" onClick={() => open('patient')}>{translate("Registrarse como Paciente")} <img src={arrow} alt="" /></button>
            <button className="button secondary" onClick={() => open('professional')}>{translate("Registrarse como Médico")}</button></div>
            <p className="login-prompt"><span>{translate("¿YA TIENES UNA CUENTA?")}</span><button className="text-button" onClick={() => open('login')}>{translate("Iniciar Sesión")} <img src={loginArrow} alt="" /></button></p></>}
      </div>
      <div className="hero-visual"><img className="hero-photo" src={hero} alt={translate("Un profesional y una paciente conversan en una consulta luminosa")} fetchPriority="high" />
        <div className="analysis-badge"><span className="analysis-icon"><img src={analysisIcon} alt="" /></span><span><small>{translate("CONOCE TU SALUD")}</small><strong>{translate("Información para cuidarte")}</strong></span></div>
      </div>
    </section>
    <BenefitCards /><PrivacyBanner />
  </main>;
}
