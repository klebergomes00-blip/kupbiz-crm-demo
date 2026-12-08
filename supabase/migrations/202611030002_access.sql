begin;
create function private.lock_admin(org uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.organizations where id=org for update;
 if private.role_in(org) is distinct from 'administrador'::public.member_role then raise exception 'Acesso negado' using errcode='42501'; end if;
end;
$$;
revoke all on function private.lock_admin(uuid) from public;

-- Só o operador do banco pode inicializar uma organização, para um usuário confirmado já existente.
create function private.bootstrap_organization(org_name text, admin_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 if not exists(select 1 from auth.users where id=admin_user and email_confirmed_at is not null) then raise exception 'Usuário confirmado necessário'; end if;
 insert into public.organizations(name) values(org_name) returning id into org;
 insert into public.organization_members(organization_id,user_id,role) values(org,admin_user,'administrador');
 insert into public.audit_events(organization_id,actor_id,action,entity_id) values(org,admin_user,'organization.bootstrap',org);
 return org;
end;
$$;
revoke all on function private.bootstrap_organization(text,uuid) from public,anon,authenticated;

create function public.change_member(org uuid, target_user uuid, new_role public.member_role, is_active boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.lock_admin(org);
 if new_role is null or is_active is null then raise exception 'Dados inválidos'; end if;
 if not exists(select 1 from public.organization_members where organization_id=org and user_id=target_user) then raise exception 'Membro indisponível'; end if;
 if exists(select 1 from public.organization_members where organization_id=org and user_id=target_user and role='administrador' and active)
 and (new_role<>'administrador' or not is_active)
 and (select count(*) from public.organization_members where organization_id=org and role='administrador' and active)<=1 then raise exception 'Não é possível remover o último administrador'; end if;
 update public.organization_members set role=new_role,active=is_active where organization_id=org and user_id=target_user;
 insert into public.audit_events(organization_id,actor_id,action,entity_id,details) values(org,auth.uid(),'member.changed',target_user,jsonb_build_object('role',new_role,'active',is_active));
end;
$$;

create function public.create_invitation(org uuid, invited_email text, invited_role public.member_role) returns text language plpgsql security definer set search_path='' as $$
declare token text := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''); invite uuid;
begin
 perform private.lock_admin(org);
 insert into public.organization_invitations(organization_id,email,role,token_hash,invited_by)
 values(org,lower(trim(invited_email)),invited_role,encode(sha256(convert_to(token,'UTF8')),'hex'),auth.uid()) returning id into invite;
 insert into public.audit_events(organization_id,actor_id,action,entity_id) values(org,auth.uid(),'invitation.created',invite);
 return token;
end;
$$;
create function public.revoke_invitation(org uuid, invitation uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.lock_admin(org);
 update public.organization_invitations set revoked_at=now() where id=invitation and organization_id=org and accepted_at is null and revoked_at is null;
 if not found then raise exception 'Convite indisponível'; end if;
 insert into public.audit_events(organization_id,actor_id,action,entity_id) values(org,auth.uid(),'invitation.revoked',invitation);
end;
$$;
create function public.accept_invitation(token text) returns uuid language plpgsql security definer set search_path='' as $$
declare invitation public.organization_invitations; verified_email text; org uuid;
begin
 if auth.uid() is null or length(token)<>64 then raise exception 'Convite inválido'; end if;
 select lower(email) into verified_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 -- Serializar aceitação e administração na organização antes de bloquear o convite.
 select organization_id into org from public.organization_invitations where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex');
 perform 1 from public.organizations where id=org for update;
 select * into invitation from public.organization_invitations where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') for update;
 if invitation.id is null or verified_email is null or invitation.email<>verified_email or invitation.accepted_at is not null or invitation.revoked_at is not null or invitation.expires_at<=now() then raise exception 'Convite inválido ou expirado'; end if;
 -- Convites não reativam membros nem alteram permissões já concedidas.
 insert into public.organization_members(organization_id,user_id,role) values(invitation.organization_id,auth.uid(),invitation.role);
 update public.organization_invitations set accepted_at=now() where id=invitation.id;
 insert into public.audit_events(organization_id,actor_id,action,entity_id) values(invitation.organization_id,auth.uid(),'invitation.accepted',invitation.id);
 return invitation.organization_id;
end;
$$;
revoke all on function public.change_member(uuid,uuid,public.member_role,boolean), public.create_invitation(uuid,text,public.member_role), public.revoke_invitation(uuid,uuid), public.accept_invitation(text) from public,anon;
grant execute on function public.change_member(uuid,uuid,public.member_role,boolean), public.create_invitation(uuid,text,public.member_role), public.revoke_invitation(uuid,uuid), public.accept_invitation(text) to authenticated;
commit;
