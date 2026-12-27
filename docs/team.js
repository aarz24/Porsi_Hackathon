import { esc, t, btn, setLanguage, language } from './ui.js';
import { icon } from './art.js';
import { apiPath, isCloud } from './database.js';

function accountError(path,status) {
  const offline=t('Cannot reach the account service.','Layanan akun tidak tersedia.');
  if(status===429)return t('Too many attempts. Try again later.','Terlalu banyak percobaan. Coba lagi nanti.');
  if(isCloud()){
    if(status===403)return t('This account needs team access. Contact the owner.',
      'Akun ini memerlukan akses tim. Hubungi pemilik.');
    if(status===503)return t('The cloud service is unavailable. Ask the owner to check the deployment.',
      'Layanan awan tidak tersedia. Minta pemilik memeriksa konfigurasi server.');
    if([400,401,422].includes(status)){
      if(path==='recover')return t('Check your new password. If this link has expired or was already used, request a new one.',
        'Periksa kata sandi baru. Jika tautan sudah kedaluwarsa atau digunakan, minta tautan baru.');
      if(path==='password')return t('Check your current password and choose a different new password.',
        'Periksa kata sandi saat ini dan pilih kata sandi baru yang berbeda.');
      if(path==='forgot')return t('Check your email address.','Periksa alamat email Anda.');
      return t('Check your email and password.','Periksa email dan kata sandi Anda.');
    }
    return offline;
  }
  return ({
    400: path==='join' ? t('Check the invitation code. It may be expired or already used.',
      'Periksa kode undangan. Kode mungkin kedaluwarsa atau sudah digunakan.') :
      t('Check the username and password requirements.','Periksa ketentuan nama pengguna dan kata sandi.'),
    401: t('Check your username and password.','Periksa nama pengguna dan kata sandi.'),
    403: t('Owner access required.','Hanya pemilik yang dapat mengakses.'),
    409: t('That username or account is already in use.','Nama atau akun tersebut sudah digunakan.'),
  })[status] || offline;
}

async function account(path, fields) {
  let response;
  try{
    response = await fetch(apiPath('auth/'+path), {
      cache:'no-store', signal: AbortSignal.timeout(20000),
      ...(fields ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields)} : {}),
    });
  }catch{throw Error(accountError(path,0));}
  if (!response.ok) {
    if (response.status===401 && !['login','password','recover','session'].includes(path)) location.reload();
    throw Error(accountError(path,response.status));
  }
  try{return await response.json();}
  catch{throw Error(accountError(path,0));}
}

export async function logout(){
  await account('logout',{});
  location.reload();
}

const label = () => t('Team access','Akses tim');
const owner = () => t('Owner','Pemilik');
const member = () => t('Member','Anggota');
const formError = '<p class="team-error" role="alert"></p>';

function passwordInput(kind){
  const login=kind==='login', change=kind==='password'||kind==='recover';
  const limits=isCloud()?'minlength="15"':'minlength="15" maxlength="256"';
  const help=isCloud()?t('Use at least 15 characters and up to 72 bytes. Some characters use more than one byte.',
    'Gunakan minimal 15 karakter dan maksimal 72 bita. Beberapa karakter memakai lebih dari satu bita.'):
    t('Use 15–128 characters. Save it in your password manager.','Gunakan 15–128 karakter. Simpan di pengelola kata sandi.');
  return `<label>${change?t('New password','Kata sandi baru'):t('Password','Kata sandi')}
    <input type="password" name="password" required autocomplete="${login?'current-password':'new-password'}" ${login?'':limits}>
    ${login?'':`<small>${help}</small>`}</label>`;
}

function identityInput(kind) {
  if(kind==='recover')return '';
  if(kind==='password')return `<label>${t('Current password','Kata sandi saat ini')}<input type="password" name="currentPassword" required autocomplete="current-password"></label>`;
  if(isCloud())return `<label>Email<input type="email" name="email" autocomplete="username" autocapitalize="off" spellcheck="false" required maxlength="254"></label>`;
  return `<label>${t('Username','Nama pengguna')}<input name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required minlength="3" maxlength="32">
    ${kind==='login'?'':`<small>${t('3–32 letters, numbers, dots, hyphens or underscores.','3–32 huruf, angka, titik, tanda hubung, atau garis bawah.')}</small>`}</label>`;
}

function credentials(kind) {
  const submit = {
    login:t('Sign in','Masuk'), join:t('Join team','Bergabung'), owner:t('Create owner account','Buat akun pemilik'),
    forgot:t('Send reset link','Kirim tautan reset'), recover:t('Save new password','Simpan kata sandi baru'),
    password:t('Change password','Ubah kata sandi')
  }[kind];
  return `<form id="${kind}-form" data-account="${kind}" method="post">
    ${kind==='join'?`<label>${t('Invitation code','Kode undangan')}<input name="code" required autocomplete="off" autocapitalize="off" spellcheck="false"></label>`:''}
    ${identityInput(kind)}
    ${kind==='forgot'?'<p role="status" class="team-status"></p>':passwordInput(kind)}
    ${formError}<button class="primary" type="submit">${submit}${icon('arrow')}</button></form>`;
}

function handleForm(root,tokenHash) {
  const form=root.querySelector('form[data-account]');
  if(!form)return;
  form.onsubmit=async event=>{
    event.preventDefault();
    event.stopPropagation();
    const submit=form.querySelector('[type=submit]');
    if(submit.disabled)return;
    const fields=Object.fromEntries(new FormData(form));
    const kind=form.dataset.account;
    const error=form.querySelector('.team-error');
    error.textContent='';
    if (fields.code) fields.code=fields.code.trim();
    if (fields.email) fields.email=fields.email.trim();
    if (kind==='recover') fields.tokenHash=tokenHash;
    if (kind!=='login' && kind!=='forgot') {
      const length=[...fields.password].length;
      const tooLong=isCloud()?new TextEncoder().encode(fields.password).length>72:length>128;
      if (length<15 || tooLong || (fields.username && !/^[a-zA-Z0-9._-]{3,32}$/.test(fields.username.trim()))) {
        error.textContent=t('Check the requirements above.','Periksa ketentuan di atas.');
        return;
      }
    }
    submit.disabled=true;
    try{
      await account(kind==='owner'?'setup':kind,fields);
      form.reset();
      if(kind==='forgot'){
        root.querySelector('.access-card>p').hidden=true;
        form.querySelector('label').hidden=true;
        submit.hidden=true;
        form.querySelector('.team-status').textContent=t('If the address is registered, check your inbox for a password reset link.',
          'Jika alamat email terdaftar, periksa kotak masuk untuk melihat tautan reset kata sandi.');
        return;
      }
      location.reload();
    }catch(e){
      error.textContent=e.message;
      submit.disabled=false;
    }
  };
}

function signIn(kind='login',tokenHash) {
  const cloud=isCloud();
  const title={
    login:t('Sign in','Masuk'), join:t('Join the team','Bergabung dengan tim'),
    forgot:t('Reset password','Atur ulang kata sandi'), recover:t('New password','Kata sandi baru'),
  }[kind];
  const description={
    login:cloud?t('Use the email address your team owner approved.',
      'Gunakan alamat email yang disetujui pemilik tim.'):
      t('Open your team’s saved shifts and assignments.','Buka sif dan penugasan yang disimpan tim.'),
    join:t('Ask the owner for a one-time invitation. Team members can view and edit all shifts.',
      'Minta undangan sekali pakai dari pemilik. Anggota bisa melihat dan mengubah semua sif.'),
    forgot:t('Enter your account email to request a password reset link.',
      'Masukkan email akun Anda untuk meminta tautan reset kata sandi.'),
    recover:t('Choose a new password for your Porsi account.',
      'Pilih kata sandi baru untuk akun Porsi Anda.'),
  }[kind];
  const next=kind==='login'?(cloud?'forgot':'join'):'login';
  const link={
    login:t('Back to sign in','Kembali untuk masuk'), forgot:t('Forgot password?','Lupa kata sandi?'),
    join:t('Join with an invitation code','Gabung dengan kode undangan')
  }[next];
  document.documentElement.lang=language();
  document.title=title+' · Porsi';
  document.body.className='signed-out';
  const host=document.querySelector('#workspace');
  host.innerHTML=`<main id="main" class="access-page">
    <section class="card access-card">
      <div class="space"><div class="brand"><img class="wordmark" src="./porsi.jpg" width="128" height="68" alt="Porsi"></div>
      <button class="plain" data-auth="language">${t('Bahasa Indonesia','English')}</button></div>
      <h1>${title}</h1>
      <p>${description}</p>
      ${credentials(kind)}
      <button class="link" data-auth="${next}">${link}</button>
    </section>
    <div class="access-art"><img alt="" src="./scooter.svg"></div></main>`;
  handleForm(host,tokenHash);
  host.onclick=e=>{
    const action=e.target.closest('[data-auth]')?.dataset.auth;
    if (!action) return;
    if(action==='language'){
      setLanguage(t('id','en'));
      try{localStorage.setItem('porsi.lang',language());}catch{}
      signIn(kind,tokenHash);
    }else signIn(next);
  };
}

export async function authenticate() {
  if(isCloud()){
    // Pasting the link into an open tab may only navigate to a new fragment.
    window.addEventListener('hashchange',()=>{
      if(location.hash.startsWith('#recover='))location.reload();
    });
    // Keep the single-use credential out of history, the DOM and storage.
    const url=new URL(location.href);
    const hash=new URLSearchParams(url.hash.slice(1)).get('recover');
    if(hash!==null){
      url.hash='';
      history.replaceState(history.state,'',url);
      signIn(hash?'recover':'forgot',hash);
      return false;
    }
  }
  const session=await account('session');
  if((isCloud()||session.active)&&!session.user){
    signIn();
    return false;
  }
  // Revalidate even in a dialog or on a screen holding a draft. A revoked
  // account must not keep an active workspace open on a shared machine.
  let checking=false;
  async function check(){
    if(checking||document.hidden)return;
    checking=true;
    try{
      const now=await account('session');
      if(now.active!==session.active || now.user?.id!==session.user?.id) location.reload();
    }catch{ /* An interrupted request is handled by the data workspace. */ }
    finally{checking=false;}
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pageshow',e=>{if(e.persisted)check();});
  window.setInterval(check,isCloud()?60000:15000);
  return true;
}

export async function openTeam(panel,modal) {
  const {active,user}=await account('session');
  const cloud=isCloud();
  if((active||cloud)&&!user)return location.reload();
  if(!active&&!cloud){
    modal(label(),`<div class="team"><h3>${t('Set up the first owner','Siapkan pemilik pertama')}</h3>
      <p>${t('All existing shifts will stay here. Everyone will need to sign in, including on this computer. Only the owner can manage invitations.',
      'Semua sif tetap tersimpan. Semua orang harus masuk, termasuk di komputer ini. Hanya pemilik yang bisa mengelola undangan.')}</p>
      <p class="hint">${t('There is no email password reset. Keep this password safe.','Tidak ada pengaturan ulang lewat email. Simpan kata sandi ini dengan aman.')}</p>
      ${credentials('owner')}</div>`);
    handleForm(panel);
    return;
  }
  const admin=user.role==='owner';
  const team=admin&&!cloud?await account('team'):null;
  const invite=t('Create invitation','Buat undangan');
  modal(label(),`<div class="team">
    <div class="space"><b>${esc(user.username)} · ${admin?owner():member()}</b>${btn('logout',t('Sign out','Keluar'))}</div>
    <p class="hint">${t('All members can view and edit every saved shift.','Semua anggota bisa melihat dan mengubah setiap sif tersimpan.')}</p>
    ${cloud&&admin?`<p class="info">${t('Manage accounts in Supabase Auth. Add or remove team access in the porsi_members table.',
      'Kelola akun di Supabase Auth. Tambah atau hapus akses tim di tabel porsi_members.')}</p>`:''}
    ${team?`<div class="team-list">${team.members.filter(m=>m.role==='member').map(m=>
      `<div class="space"><b>${esc(m.username)}</b><button type="button" class="link" data-revoke="${esc(m.id)}">${t('Remove','Hapus')}</button></div>`
    ).join('')||`<small>${t('No other members yet.','Belum ada anggota lain.')}</small>`}</div>
    <div id="remove-member" hidden></div>
    <div class="space">${btn('invite',invite,'plus','tinted')}
      ${btn('clear-invites',t('Cancel invitations','Batalkan undangan'),'','link',team.pending?'':'hidden')}</div>
    <p id="pending-count">${t('Unused invitations','Undangan belum dipakai')} · ${team.pending}</p>
    <div id="invite-result" role="status"></div>`:''}
    <details><summary>${t('Change password','Ubah kata sandi')}</summary>
      ${cloud?'':`<small>${t('This signs out your other sessions.','Sesi Anda yang lain akan keluar.')}</small>`}
      ${credentials('password')}</details>
    <div class="team-error" role="alert"></div></div>`);
  const root=panel.querySelector('.team');
  handleForm(root);
  root.onclick=async event=>{
    const button=event.target.closest('button');
    if(!button||button.type==='submit')return;
    event.stopPropagation();
    const {action,revoke}=button.dataset;
    const error=root.querySelector(':scope > .team-error');
    error.textContent='';
    if(revoke){
      const name=team.members.find(m=>m.id===revoke).username;
      const box=root.querySelector('#remove-member');
      box.hidden=false;
      box.innerHTML=`<p>${t('Remove','Hapus')} <b>${esc(name)}</b>${t(' and close all their sessions?',' dan tutup semua sesinya?')}</p>
        <div class="end">${btn('dismiss',t('Cancel','Batal'))}${btn('confirm-revoke',t('Remove member','Hapus anggota'),'','primary',`data-id="${esc(revoke)}"`)}</div>`;
      box.querySelector('button').focus();
      return;
    }
    if(action==='dismiss'){root.querySelector('#remove-member').hidden=true;return;}
    if(action==='copy-code'){
      const input=root.querySelector('#invite-code');
      input.select();
      try{await navigator.clipboard.writeText(input.value);button.textContent=t('Copied','Disalin');}
      catch{button.textContent=t('Selected','Dipilih');}
      return;
    }
    if(root.hasAttribute('aria-busy'))return;
    root.setAttribute('aria-busy','true');
    button.disabled=true;
    try{
      if(action==='logout')await logout();
      else if(action==='invite'){
        const {code,expiresAt}=await account('invite',{});
        root.querySelector('#invite-result').innerHTML=`<label>${t('One-time invitation code','Kode undangan sekali pakai')}
          <input readonly id="invite-code" value="${esc(code)}"></label>
          <small>${t('Share privately. Expires','Bagikan secara pribadi. Berlaku hingga')} ${new Date(expiresAt).toLocaleString(t('en-GB','id-ID'),{timeZone:'Asia/Jakarta'})} WIB.</small>
          ${btn('copy-code',t('Copy code','Salin kode'),'copy','link')}`;
        root.querySelector('[data-action=clear-invites]').hidden=false;
        root.querySelector('#pending-count').textContent=t('Unused invitations','Undangan belum dipakai')+' · '+(++team.pending);
        root.querySelector('#invite-code').focus();
      }else if(action==='confirm-revoke'||action==='clear-invites'){
        if(action==='confirm-revoke')await account('revoke',{memberId:button.dataset.id});
        else await account('clear-invites',{});
        if(root.isConnected)await openTeam(panel,modal);
      }
    }catch(e){error.textContent=e.message;}
    finally{root.removeAttribute('aria-busy');button.disabled=false;}
  };
}

export async function showActivity(panel,modal,info) {
  const response=await fetch(apiPath('shifts/'+info.id+'/activity'),{cache:'no-store'});
  if(response.status===401)return location.reload();
  if(!response.ok)throw Error(t('Could not load activity.','Aktivitas tidak dapat dimuat.'));
  const {entries}=await response.json();
  const names={
    create:t('Created shift','Membuat sif'),edit:t('Edited network','Mengubah jaringan'),
    cancel:t('Tested cancellation','Menguji pembatalan'),message:t('Confirmed messages','Mengonfirmasi pesan'),
    simulate:t('Applied simulation','Menerapkan simulasi'),restore:t('Restored a run','Memulihkan rencana'),
    undo:t('Undid a change','Mengurungkan perubahan'),reset:t('Reset shift','Mengatur ulang sif')
  };
  modal(t('Shift activity','Aktivitas sif'),`<p>${esc(info.name)} · ${t('Latest 30 changes','30 perubahan terbaru')}</p>
    ${entries.map(entry=>`<div class="leg"><b>#${entry.revision} · ${names[entry.action]}</b>
      <small>${esc(entry.username??t('Local session','Sesi lokal'))} · ${new Date(entry.updatedAt).toLocaleString(t('en-GB','id-ID'),{timeZone:'Asia/Jakarta'})} WIB</small></div>`).join('')||
      `<p class="empty">${t('New changes will appear here.','Perubahan baru akan tampil di sini.')}</p>`}`);
}
