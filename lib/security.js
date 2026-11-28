import {randomBytes,createHmac,timingSafeEqual,scryptSync,createHash} from 'node:crypto';
export const hashPassword = password => {const salt=randomBytes(16).toString('hex');return `${salt}:${scryptSync(password,salt,64).toString('hex')}`;};
export function verifyPassword(password, encoded) {
  if(typeof password!=='string'||password.length>1024||typeof encoded!=='string') return false;
  const [salt,hash]=encoded.split(':');
  if(!/^[a-f0-9]{32}$/.test(salt??'')||!/^[a-f0-9]{128}$/.test(hash??'')) return false;
  return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,'hex'));
}
export function signSession(user,secret) {
  const payload=Buffer.from(JSON.stringify({...user,csrf:randomBytes(24).toString('hex'),expires:Date.now()+8*60*60*1000})).toString('base64url');
  return `${payload}.${createHmac('sha256',secret).update(payload).digest('base64url')}`;
}
export function readSession(token,secret) {
  try {
    const [payload,sig,...rest]=token.split('.');
    if(rest.length||!payload||!sig) return null;
    const a=Buffer.from(sig,'base64url'),b=createHmac('sha256',secret).update(payload).digest();
    if(a.length!==b.length||!timingSafeEqual(a,b))return null;
    const user=JSON.parse(Buffer.from(payload,'base64url'));
    return ['admin','guest'].includes(user.role)&&user.expires>Date.now()?user:null;
  } catch {return null;}
}
export const fingerprint = value => createHash('sha256').update(String(value)).digest('hex');
export function verifyConfiguredPassword(password,encoded,secret) {
  if(encoded)return verifyPassword(password,encoded);
  if(typeof password!=='string'||password.length>1024||typeof secret!=='string'||secret.length<12)return false;
  return timingSafeEqual(createHash('sha256').update(password).digest(),createHash('sha256').update(secret).digest());
}
