import { Segmented, Tooltip } from 'antd'
import type * as GeoJSON from 'geojson'
import { Maximize2, Minus, Plus } from 'lucide-react'
import type { GeoJSONSource, LngLatBoundsLike, MapLayerMouseEvent } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import MapGL, { AttributionControl, Layer, Popup, Source, type MapRef } from 'react-map-gl/maplibre'
import type { DeviceMapItem, GeoPoint, LeakStatus, PipeMapItem } from '@/api/types'
import { Glyph } from '@/components/StatusBadge'
import { useUi } from '@/stores/ui'
import { STATUS_META } from '@/theme/status'
import { usePalette } from '@/theme/usePalette'
import { basemapStyle, LABEL_FONT, MAP_REGION } from './basemaps'
import { addMarkerImages, loadMarkerImages } from './markers'
import './MapView.css'
import './worker'

export interface MapLeak {
  id: string
  code?: string
  status: LeakStatus
  location: GeoPoint
}
export interface MapZone {
  id: string
  name: string
  boundary: GeoPoint[]
}
export interface MapAsset {
  id: string
  code: string
  type: string
  location: GeoPoint
}
export type MapPipe = Pick<PipeMapItem, 'id' | 'path'> & Partial<PipeMapItem> & { color?: string }
export type MapSelection = { type: 'device' | 'leak' | 'pipe' | 'zone' | 'asset'; id: string }

export interface MapViewProps {
  devices?: DeviceMapItem[]
  /** Draw sensors small and faint, as context behind something else (e.g. leak points). */
  mutedDevices?: boolean
  leaks?: MapLeak[]
  pipes?: MapPipe[]
  zones?: MapZone[]
  assets?: MapAsset[]
  /** Highlighted line, e.g. the pipe run between two correlated sensors. */
  route?: GeoPoint[]
  selected?: MapSelection | null
  /** Called with the clicked feature, or `null` when empty map is clicked. */
  onSelect?: (selection: MapSelection | null, at: GeoPoint) => void
  /** Content anchored to a coordinate. */
  popup?: { at: GeoPoint; content: ReactNode } | null
  onPopupClose?: () => void
  /** Initial camera, used until data arrives. */
  initialView?: { center: GeoPoint; zoom: number }
  /** Change this value to re-fit the camera to the data (e.g. the project id). */
  fitKey?: string | number
  /** Fly to this point when it changes. */
  focus?: (GeoPoint & { zoom?: number }) | null
  cluster?: boolean
  /** Which legends to show. */
  legend?: ('devices' | 'leaks')[]
  showBasemapSwitch?: boolean
  /** Extra react-map-gl sources/layers. */
  children?: ReactNode
  style?: CSSProperties
  className?: string
}

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const pt = (p: GeoPoint): [number, number] => [p.lng, p.lat]

/**
 * The one map component of the application. Draws zones, pipes, assets, sensors and leak
 * points from plain arrays; pages decide what to pass and how to react to selection.
 */
export function MapView(props: MapViewProps) {
  const { devices, mutedDevices, leaks, pipes, zones, assets, route, selected, onSelect, popup, onPopupClose, initialView, fitKey, focus, cluster = true, legend = ['devices'], showBasemapSwitch = true, children, style, className } = props
  const { t } = useTranslation()
  const mode = useUi((s) => s.theme)
  const basemap = useUi((s) => s.basemap)
  const setBasemap = useUi((s) => s.setBasemap)
  const p = usePalette()
  const mapRef = useRef<MapRef>(null)
  const [imagesReady, setImagesReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const onSatellite = basemap === 'satellite'

  useEffect(() => {
    let alive = true
    void loadMarkerImages().then(() => alive && setImagesReady(true))
    return () => {
      alive = false
    }
  }, [])

  // Basemap styles sometimes reference an icon their sprite does not contain. Supply our own
  // marker images on demand and a transparent pixel for anything else, instead of a warning.
  const attachMap = useCallback((ref: MapRef | null) => {
    mapRef.current = ref
    const map = ref?.getMap()
    map?.setMissingStyleImageResolver((id) => {
      if (id.startsWith('dev-') || id.startsWith('leak-')) addMarkerImages(map)
      else if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) })
    })
  }, [])

  const syncImages = useCallback(() => {
    const map = mapRef.current?.getMap()
    if (map && imagesReady) addMarkerImages(map)
  }, [imagesReady])
  useEffect(syncImages, [syncImages, loaded])

  // ---- GeoJSON sources -------------------------------------------------
  const deviceData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (devices ?? []).map((d) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [d.lng, d.lat] },
        properties: { id: d.id, name: d.name, status: d.status, rank: { alarm: 3, normal: 2, sleep: 1, offline: 0 }[d.status] },
      })),
    }),
    [devices],
  )
  const leakData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (leaks ?? []).map((l) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: pt(l.location) }, properties: { id: l.id, status: l.status, code: l.code ?? '' } })),
    }),
    [leaks],
  )
  const pipeData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (pipes ?? []).map((x) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: x.path.map(pt) },
        properties: { id: x.id, color: x.color ?? null, width: x.diameterMm ? (x.diameterMm >= 300 ? 3.2 : x.diameterMm >= 200 ? 2.4 : 1.6) : 1.8, inactive: x.status && x.status !== 'in_service' ? 1 : 0 },
      })),
    }),
    [pipes],
  )
  const zoneData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (zones ?? []).map((z) => {
        const ring = z.boundary.map(pt)
        return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] }, properties: { id: z.id, name: z.name } }
      }),
    }),
    [zones],
  )
  const assetData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (assets ?? []).map((a) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: pt(a.location) }, properties: { id: a.id, type: a.type, code: a.code } })),
    }),
    [assets],
  )
  const routeData = useMemo<GeoJSON.FeatureCollection>(
    () => (route && route.length > 1 ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: route.map(pt) }, properties: {} }] } : empty),
    [route],
  )

  // ---- Camera ----------------------------------------------------------
  const bounds = useMemo<LngLatBoundsLike | null>(() => {
    const pts: [number, number][] = [
      ...(devices ?? []).map((d) => [d.lng, d.lat] as [number, number]),
      ...(leaks ?? []).map((l) => pt(l.location)),
      ...(zones ?? []).flatMap((z) => z.boundary.map(pt)),
      ...(route ?? []).map(pt),
    ]
    if (!pts.length) for (const x of pipes ?? []) pts.push(...x.path.map(pt))
    if (!pts.length) return null
    const xs = pts.map((x) => x[0])
    const ys = pts.map((x) => x[1])
    return [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ]
  }, [devices, leaks, zones, pipes, route])

  const fit = useCallback(
    (animate = true) => {
      if (bounds) mapRef.current?.fitBounds(bounds, { padding: 56, maxZoom: 17, duration: animate ? 500 : 0 })
    },
    [bounds],
  )
  // Fit once when data first arrives, and again whenever `fitKey` changes.
  // Data for a new key often arrives a moment after the key changes, so keep fitting for a
  // short settling period; after that the camera belongs to the user.
  const fitted = useRef<{ key: string | number | null; at: number }>({ key: null, at: 0 })
  useEffect(() => {
    if (!loaded || !bounds) return
    const key = fitKey ?? '__initial__'
    const now = Date.now()
    if (fitted.current.key !== key) {
      fitted.current = { key, at: now }
      fit(false)
    } else if (now - fitted.current.at < 2000) {
      fit(false)
    }
  }, [loaded, bounds, fitKey, fit])

  useEffect(() => {
    if (focus && loaded) mapRef.current?.flyTo({ center: [focus.lng, focus.lat], zoom: Math.max(focus.zoom ?? 16, mapRef.current.getZoom()), duration: 600 })
  }, [focus, loaded])

  // ---- Interaction -----------------------------------------------------
  const interactiveLayerIds = useMemo(() => ['mv-device', 'mv-cluster', 'mv-leak', 'mv-asset', 'mv-pipe-hit', 'mv-zone-fill'], [])
  const onClick = useCallback(
    (e: MapLayerMouseEvent) => {
      const at = { lat: e.lngLat.lat, lng: e.lngLat.lng }
      const f = e.features?.[0]
      if (!f) return onSelect?.(null, at)
      const map = mapRef.current?.getMap()
      const layer = f.layer.id
      if (layer === 'mv-cluster' && map) {
        const src = map.getSource('mv-devices') as GeoJSONSource
        void src.getClusterExpansionZoom(f.properties.cluster_id as number).then((zoom) => {
          map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: zoom + 0.3, duration: 400 })
        })
        return
      }
      const id = String(f.properties.id)
      const type = layer === 'mv-device' ? 'device' : layer === 'mv-leak' ? 'leak' : layer === 'mv-asset' ? 'asset' : layer === 'mv-pipe-hit' ? 'pipe' : 'zone'
      const coords = f.geometry.type === 'Point' ? { lng: (f.geometry.coordinates as number[])[0], lat: (f.geometry.coordinates as number[])[1] } : at
      onSelect?.({ type, id }, coords)
    },
    [onSelect],
  )
  const [cursor, setCursor] = useState('')

  const sel = (type: MapSelection['type']) => (selected?.type === type ? selected.id : '')
  const haloColor = onSatellite ? '#FFFFFF' : p.text
  const pipeColor = onSatellite ? '#9FD0FF' : p.pipe
  const zoneLine = onSatellite ? '#FFFFFF' : p.textSecondary

  return (
    <div className={`mv ${className ?? ''}`} style={style} data-basemap={basemap}>
      <MapGL
        ref={attachMap}
        initialViewState={{ longitude: initialView?.center.lng ?? MAP_REGION.center.lng, latitude: initialView?.center.lat ?? MAP_REGION.center.lat, zoom: initialView?.zoom ?? MAP_REGION.zoom }}
        maxBounds={MAP_REGION.bounds}
        mapStyle={basemapStyle(basemap, mode)}
        attributionControl={false}
        interactiveLayerIds={interactiveLayerIds}
        onClick={onClick}
        onMouseEnter={() => setCursor('pointer')}
        onMouseLeave={() => setCursor('')}
        cursor={cursor}
        onLoad={(e) => {
          // Start with the attribution collapsed so it does not cover the legend.
          e.target.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
          setLoaded(true)
        }}
        onStyleData={syncImages}
        dragRotate={false}
        touchPitch={false}
        style={{ width: '100%', height: '100%' }}
      >
        <AttributionControl compact position="bottom-right" />

        <Source id="mv-zones" type="geojson" data={zoneData}>
          <Layer id="mv-zone-fill" type="fill" paint={{ 'fill-color': onSatellite ? '#FFFFFF' : p.zoneFill, 'fill-opacity': ['case', ['==', ['get', 'id'], sel('zone')], 0.16, 0.05] }} />
          <Layer id="mv-zone-line" type="line" paint={{ 'line-color': zoneLine, 'line-width': ['case', ['==', ['get', 'id'], sel('zone')], 2.4, 1.2], 'line-dasharray': [3, 2], 'line-opacity': 0.8 }} />
          <Layer id="mv-zone-label" type="symbol" maxzoom={15} layout={{ 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-letter-spacing': 0.02 }} paint={{ 'text-color': onSatellite ? '#FFFFFF' : p.textSecondary, 'text-halo-color': onSatellite ? '#000000' : p.surface, 'text-halo-width': 1.4 }} />
        </Source>

        <Source id="mv-pipes" type="geojson" data={pipeData}>
          <Layer id="mv-pipe" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['coalesce', ['get', 'color'], pipeColor], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['*', ['get', 'width'], 0.5], 16, ['*', ['get', 'width'], 1.5]], 'line-opacity': ['case', ['==', ['get', 'inactive'], 1], 0.35, 0.85] }} />
          <Layer id="mv-pipe-selected" type="line" filter={['==', ['get', 'id'], sel('pipe')]} layout={{ 'line-cap': 'round' }} paint={{ 'line-color': p.normal, 'line-width': 6, 'line-opacity': 0.9 }} />
          <Layer id="mv-pipe-hit" type="line" paint={{ 'line-color': '#000', 'line-width': 14, 'line-opacity': 0 }} />
        </Source>

        <Source id="mv-route" type="geojson" data={routeData}>
          <Layer id="mv-route-case" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': p.surface, 'line-width': 9, 'line-opacity': 0.9 }} />
          <Layer id="mv-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': p.normal, 'line-width': 5 }} />
        </Source>

        <Source id="mv-assets" type="geojson" data={assetData}>
          <Layer id="mv-asset" type="circle" minzoom={14.5} paint={{ 'circle-radius': ['case', ['==', ['get', 'id'], sel('asset')], 6, 3.5], 'circle-color': p.surface, 'circle-stroke-color': ['case', ['==', ['get', 'id'], sel('asset')], p.normal, pipeColor], 'circle-stroke-width': 1.6 }} />
        </Source>

        <Source id="mv-devices" type="geojson" data={deviceData} cluster={cluster} clusterRadius={30} clusterMaxZoom={12} clusterProperties={{ alarms: ['+', ['case', ['==', ['get', 'status'], 'alarm'], 1, 0]] }}>
          <Layer id="mv-cluster" type="circle" filter={['has', 'point_count']} paint={{ 'circle-color': p.ink, 'circle-radius': ['step', ['get', 'point_count'], 14, 10, 17, 40, 21], 'circle-stroke-color': ['case', ['>', ['get', 'alarms'], 0], p.alarm, p.surface], 'circle-stroke-width': ['case', ['>', ['get', 'alarms'], 0], 3.5, 2.5] }} />
          <Layer id="mv-cluster-count" type="symbol" filter={['has', 'point_count']} layout={{ 'text-field': ['get', 'point_count_abbreviated'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-allow-overlap': true }} paint={{ 'text-color': p.onInk }} />
          <Layer id="mv-device-halo" type="circle" filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], sel('device')]]} paint={{ 'circle-radius': 17, 'circle-color': haloColor, 'circle-opacity': 0.16, 'circle-stroke-color': haloColor, 'circle-stroke-width': 2 }} />
          {imagesReady && (
            <Layer
              id="mv-device"
              type="symbol"
              filter={['!', ['has', 'point_count']]}
              layout={{ 'icon-image': ['concat', 'dev-', ['get', 'status'], '-', mode], 'icon-size': mutedDevices ? 0.6 : ['interpolate', ['linear'], ['zoom'], 11, 0.7, 15, 1], 'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'rank'], 'text-field': ['step', ['zoom'], '', 16.2, ['get', 'name']], 'text-font': LABEL_FONT, 'text-size': 11, 'text-offset': [0, 1.5], 'text-optional': true }}
              paint={{ 'icon-opacity': mutedDevices ? 0.55 : 1, 'text-color': onSatellite ? '#FFFFFF' : p.text, 'text-halo-color': onSatellite ? '#000000' : p.surface, 'text-halo-width': 1.4 }}
            />
          )}
        </Source>

        <Source id="mv-leaks" type="geojson" data={leakData}>
          <Layer id="mv-leak-halo" type="circle" filter={['==', ['get', 'id'], sel('leak')]} paint={{ 'circle-radius': 19, 'circle-color': haloColor, 'circle-opacity': 0.16, 'circle-stroke-color': haloColor, 'circle-stroke-width': 2 }} />
          {imagesReady && <Layer id="mv-leak" type="symbol" layout={{ 'icon-image': ['concat', 'leak-', ['get', 'status'], '-', mode], 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 14, 1.2], 'icon-allow-overlap': true }} />}
        </Source>

        {children}

        {popup && (
          <Popup longitude={popup.at.lng} latitude={popup.at.lat} onClose={onPopupClose} closeButton={false} closeOnClick={false} offset={16} maxWidth="340px">
            {popup.content}
          </Popup>
        )}
      </MapGL>

      {showBasemapSwitch && (
        <div className="mv__basemap">
          <Segmented
            size="small"
            value={basemap}
            onChange={(v) => setBasemap(v as 'streets' | 'satellite')}
            options={[
              { value: 'streets', label: t('labels.map') },
              { value: 'satellite', label: t('labels.satellite') },
            ]}
          />
        </div>
      )}

      <div className="mv__zoom" role="group" aria-label={t('labels.map')}>
        <Tooltip title={t('actions.zoomIn')} placement="left">
          <button type="button" aria-label={t('actions.zoomIn')} onClick={() => mapRef.current?.zoomIn()}>
            <Plus size={16} />
          </button>
        </Tooltip>
        <Tooltip title={t('actions.zoomOut')} placement="left">
          <button type="button" aria-label={t('actions.zoomOut')} onClick={() => mapRef.current?.zoomOut()}>
            <Minus size={16} />
          </button>
        </Tooltip>
        <Tooltip title={t('actions.fitMap')} placement="left">
          <button type="button" aria-label={t('actions.fitMap')} onClick={() => fit()}>
            <Maximize2 size={14} />
          </button>
        </Tooltip>
      </div>

      {legend.length > 0 && (
        <div className="mv__legend" aria-label={t('labels.legend')}>
          {legend.includes('devices') &&
            (Object.keys(STATUS_META.deviceStatus) as (keyof typeof STATUS_META.deviceStatus)[]).map((s) => (
              <span key={s} className="mv__legend-item">
                <Glyph shape={STATUS_META.deviceStatus[s].glyph} tone={STATUS_META.deviceStatus[s].tone} size={14} />
                {t(`enums:deviceStatus.${s}`)}
              </span>
            ))}
          {legend.includes('devices') && legend.includes('leaks') && <span className="mv__legend-sep" />}
          {legend.includes('leaks') &&
            (['suspected', 'confirmed', 'repaired'] as const).map((s) => (
              <span key={s} className="mv__legend-item">
                <Glyph shape={STATUS_META.leakStatus[s].glyph} tone={STATUS_META.leakStatus[s].tone} size={14} />
                {t(`enums:leakStatus.${s}`)}
              </span>
            ))}
        </div>
      )}
    </div>
  )
}
