/** Organizations, projects and project membership. */
import { http } from 'msw'
import type { Organization, OrganizationCreate, OrganizationPage, OrganizationUpdate, Project, ProjectCreate, ProjectMember, ProjectMemberList, ProjectPage, ProjectUpdate, SetProjectMembersRequest, User } from '@/api/types'
import { audit, db, nextId, nowIso, refreshCounts, userRef } from '../db'
import { authed, conflict, created, forbidden, hasPermission, invalid, noContent, notFound, ok, page, path, query, search, sorted } from '../http'

const WRITE = 'organizations.write'

const members = (projectId: string): ProjectMember[] =>
  db.users
    .filter((u) => u.organizationId && u.projectIds.includes(projectId))
    .map((u) => ({ user: userRef(u), email: u.email, role: u.role, addedAt: u.createdAt }))

const sameCode = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export default [
  // ---------------------------------------------------------------- organizations
  http.get(path('/organizations'), authed(({ request }) => {
    const q = query(request)
    const items = search(db.organizations, q.get('q'), (o) => [o.name, o.code, o.country, o.contactName])
    return ok<OrganizationPage>(page(sorted(items, q.get('sort') ?? 'name'), q))
  })),

  http.post(path('/organizations'), authed(async ({ request, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const body = (await request.json()) as OrganizationCreate
    if (!body.name?.trim() || !body.code?.trim() || !body.country || !body.timezone) return invalid('Name, code, country and time zone are required')
    if (db.organizations.some((o) => sameCode(o.code, body.code))) return conflict(`An organization with code ${body.code.trim()} already exists`)
    const org: Organization = {
      id: nextId('org'),
      name: body.name.trim(),
      code: body.code.trim(),
      country: body.country,
      timezone: body.timezone,
      contactName: body.contactName?.trim() || null,
      contactEmail: body.contactEmail?.trim() || null,
      projectCount: 0,
      userCount: 0,
      deviceCount: 0,
      createdAt: nowIso(),
    }
    db.organizations.push(org)
    refreshCounts()
    audit(user, 'create', 'organization', { id: org.id, label: org.name }, `Created organization ${org.name}`)
    return created(org)
  })),

  http.get(path('/organizations/:organizationId'), authed(({ params }) => {
    const org = db.organizations.find((o) => o.id === params.organizationId)
    return org ? ok(org) : notFound('Organization')
  })),

  http.patch(path('/organizations/:organizationId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const org = db.organizations.find((o) => o.id === params.organizationId)
    if (!org) return notFound('Organization')
    const body = (await request.json()) as OrganizationUpdate
    if (body.name !== undefined && !body.name.trim()) return invalid('Name is required')
    if (body.code !== undefined) {
      if (!body.code.trim()) return invalid('Code is required')
      if (db.organizations.some((o) => o.id !== org.id && sameCode(o.code, body.code!))) return conflict(`An organization with code ${body.code.trim()} already exists`)
    }
    if (body.name !== undefined) org.name = body.name.trim()
    if (body.code !== undefined) org.code = body.code.trim()
    if (body.country !== undefined) org.country = body.country
    if (body.timezone !== undefined) org.timezone = body.timezone
    if (body.contactName !== undefined) org.contactName = body.contactName?.trim() || null
    if (body.contactEmail !== undefined) org.contactEmail = body.contactEmail?.trim() || null
    for (const p of db.projects) if (p.organizationId === org.id) p.organizationName = org.name
    for (const u of db.users) if (u.organizationId === org.id) u.organizationName = org.name
    refreshCounts()
    audit(user, 'update', 'organization', { id: org.id, label: org.name }, `Updated organization ${org.name}`)
    return ok(org)
  })),

  http.delete(path('/organizations/:organizationId'), authed(({ params, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const i = db.organizations.findIndex((o) => o.id === params.organizationId)
    if (i < 0) return notFound('Organization')
    const org = db.organizations[i]
    const count = db.projects.filter((p) => p.organizationId === org.id).length
    if (count > 0) return conflict(`${org.name} still has ${count} ${count === 1 ? 'project' : 'projects'}. Delete or move them first.`)
    db.organizations.splice(i, 1)
    refreshCounts()
    audit(user, 'delete', 'organization', { id: org.id, label: org.name }, `Deleted organization ${org.name}`)
    return noContent()
  })),

  // ---------------------------------------------------------------- projects
  // This is the project list itself: it is never narrowed by the header's project scope.
  http.get(path('/projects'), authed(({ request }) => {
    const q = query(request)
    let items: Project[] = db.projects
    if (q.get('organizationId')) items = items.filter((p) => p.organizationId === q.get('organizationId'))
    items = search(items, q.get('q'), (p) => [p.name, p.code, p.description, p.organizationName])
    return ok<ProjectPage>(page(sorted(items, q.get('sort') ?? 'name'), q))
  })),

  http.post(path('/projects'), authed(async ({ request, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const body = (await request.json()) as ProjectCreate
    const org = db.organizations.find((o) => o.id === body.organizationId)
    if (!org) return invalid('Unknown organization')
    if (!body.name?.trim() || !body.code?.trim() || !body.center) return invalid('Name, code and map center are required')
    if (db.projects.some((p) => sameCode(p.code, body.code))) return conflict(`A project with code ${body.code.trim()} already exists`)
    const project: Project = {
      id: nextId('prj'),
      organizationId: org.id,
      organizationName: org.name,
      name: body.name.trim(),
      code: body.code.trim(),
      description: body.description?.trim() || null,
      center: { lat: body.center.lat, lng: body.center.lng },
      zoom: body.zoom ?? 14,
      timezone: body.timezone ?? org.timezone,
      deviceCount: 0,
      openLeakCount: 0,
      memberCount: 0,
      createdAt: nowIso(),
      archived: false,
    }
    db.projects.push(project)
    // The creator can see the project they just made.
    if (user.organizationId === org.id && !user.projectIds.includes(project.id)) user.projectIds.push(project.id)
    project.memberCount = members(project.id).length
    refreshCounts()
    audit(user, 'create', 'project', { id: project.id, label: project.name, projectId: project.id }, `Created project ${project.name}`)
    return created(project)
  })),

  http.get(path('/projects/:projectId'), authed(({ params }) => {
    const project = db.projects.find((p) => p.id === params.projectId)
    return project ? ok(project) : notFound('Project')
  })),

  http.patch(path('/projects/:projectId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const project = db.projects.find((p) => p.id === params.projectId)
    if (!project) return notFound('Project')
    const body = (await request.json()) as ProjectUpdate
    if (body.name !== undefined && !body.name.trim()) return invalid('Name is required')
    if (body.code !== undefined) {
      if (!body.code.trim()) return invalid('Code is required')
      if (db.projects.some((p) => p.id !== project.id && sameCode(p.code, body.code!))) return conflict(`A project with code ${body.code.trim()} already exists`)
    }
    if (body.name !== undefined) project.name = body.name.trim()
    if (body.code !== undefined) project.code = body.code.trim()
    if (body.description !== undefined) project.description = body.description?.trim() || null
    if (body.center !== undefined) project.center = { lat: body.center.lat, lng: body.center.lng }
    if (body.zoom !== undefined) project.zoom = body.zoom
    if (body.timezone !== undefined) project.timezone = body.timezone
    if (body.archived !== undefined) project.archived = body.archived
    audit(user, 'update', 'project', { id: project.id, label: project.name, projectId: project.id }, body.archived === undefined ? `Updated project ${project.name}` : `${body.archived ? 'Archived' : 'Restored'} project ${project.name}`)
    return ok(project)
  })),

  http.delete(path('/projects/:projectId'), authed(({ params, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const i = db.projects.findIndex((p) => p.id === params.projectId)
    if (i < 0) return notFound('Project')
    const project = db.projects[i]
    const devices = db.devices.filter((d) => d.projectId === project.id).length
    if (devices > 0) return conflict(`${project.name} still has ${devices} ${devices === 1 ? 'device' : 'devices'}. Move or delete them first.`)
    db.projects.splice(i, 1)
    for (const u of db.users) u.projectIds = u.projectIds.filter((id) => id !== project.id)
    refreshCounts()
    audit(user, 'delete', 'project', { id: project.id, label: project.name }, `Deleted project ${project.name}`)
    return noContent()
  })),

  http.get(path('/projects/:projectId/members'), authed(({ params }) => {
    const project = db.projects.find((p) => p.id === params.projectId)
    return project ? ok<ProjectMemberList>({ items: members(project.id) }) : notFound('Project')
  })),

  http.put(path('/projects/:projectId/members'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, WRITE)) return forbidden()
    const project = db.projects.find((p) => p.id === params.projectId)
    if (!project) return notFound('Project')
    const body = (await request.json()) as SetProjectMembersRequest
    const next = new Map<string, User['role']>()
    for (const m of body.members ?? []) {
      const u = db.users.find((x) => x.id === m.userId)
      if (!u) return invalid(`Unknown user ${m.userId}`)
      if (!u.organizationId) return invalid(`${u.name} is platform staff and cannot be added to a project`)
      next.set(u.id, m.role)
    }
    for (const u of db.users) {
      if (!u.organizationId) continue
      const role = next.get(u.id)
      if (role) {
        if (!u.projectIds.includes(project.id)) u.projectIds.push(project.id)
        if (u.role !== role) {
          u.role = role
          u.roleName = db.roles.find((r) => r.key === role)?.name ?? u.roleName
        }
      } else {
        u.projectIds = u.projectIds.filter((id) => id !== project.id)
      }
    }
    project.memberCount = next.size
    refreshCounts()
    audit(user, 'update', 'project', { id: project.id, label: project.name, projectId: project.id }, `Set ${next.size} members of project ${project.name}`)
    return ok<ProjectMemberList>({ items: members(project.id) })
  })),
]
