// The original owner's records retain their exact v2.5 key names. No data copy,
// scan, migration, deletion, or expiry reset is required for the upgrade.
export function workspaceKey(workspaceId,key){
  if(workspaceId==='owner')return key;
  if(workspaceId==='colleague')return 'orbit:workspace:colleague:'+key;
  throw Error('Invalid workspace');
}
