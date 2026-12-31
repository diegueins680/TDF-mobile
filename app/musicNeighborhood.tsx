import { discoveryAccountOptions, setDiscoveryVisibility, setProfilePrivacy, type FollowRequest } from '../src/api/musicNeighborhood';
import { useState } from 'react';
import { Button, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { randomUUID } from 'expo-crypto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http, captureAuthSession, authSessionRequestConfig } from '../src/api/client';
import { useAuth } from '../src/providers/AuthProvider';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { emptyPreferences, followLabel, project, reason, route, neighborhoodSchema, type Mode, type MusicNode, type MusicPreferences } from '../src/features/musicNeighborhood';

export default function MusicNeighborhoodScreen() {
  const { token, partyId } = useAuth();
  return token && partyId ? <NeighborhoodView key={partyId} token={token} actor={Number(partyId)}/>
    : <Text>Inicia sesión para explorar tu red.</Text>;
}
function NeighborhoodView({ token, actor }: { token: string; actor: number }) {
  const { colors } = useAppTheme();
  const ink = { color: colors.textPrimary };
  const [mode, setMode] = useState<Mode>('artist');
  const [center, move] = useState<number>();
  const [yaw, rotate] = useState(0);
  const [selected, select] = useState<number>();
  const [draft, edit] = useState<MusicPreferences>();
  const client = useQueryClient();
  const root = ['social-v2', actor];
  const config = () => authSessionRequestConfig(captureAuthSession(token));
  const refresh = () => client.resetQueries({ queryKey: root });
  const account = useQuery(discoveryAccountOptions(String(actor), token));
  const visibility = useMutation({
    mutationFn: (visible: boolean) => {
      if (!account.data) throw new Error('Cuenta no disponible');
      return setDiscoveryVisibility(account.data, visible, token);
    }, onSettled: refresh,
  });
  const privacy = useMutation({
    mutationFn: (hidden: boolean) => {
      if (!account.data) throw new Error('Cuenta no disponible');
      return setProfilePrivacy(account.data, hidden, token);
    }, onSettled: refresh,
  });
  const answer = useMutation({ mutationFn: ({ request, operation }: { request: FollowRequest; operation: 'approve' | 'reject' }) =>
    http.post('/social/v2/relationships/'+request.partyId,
      { operation, expectedRevision:request.revision, requestKey:randomUUID() },config()), onSettled:refresh });
  const requests = account.data?.followRequests ?? [];
  const graph = useQuery({ queryKey: [...root,'neighborhood',mode,center ?? actor], gcTime: 0, retry: false,
    queryFn: async () => neighborhoodSchema.parse((await http.get<unknown>(route(mode,center),config())).data) });
  const follow = useMutation({ mutationFn: (n: MusicNode) => http.post('/social/v2/relationships/'+n.partyId,
    { operation:'follow', expectedRevision:n.revision, requestKey:randomUUID() },config()), onSettled:refresh });
  const save = useMutation({ mutationFn: (p: MusicPreferences) => http.put('/social/v2/neighborhood',p,config()),
    onSuccess: () => edit(undefined), onSettled:refresh });
  const data = graph.isError ? undefined : graph.data;
  const points = (data?.items ?? []).map(n => ({n,...project(n,yaw)})).sort((a,b) => a.depth-b.depth);
  const node = data?.items.find(n => n.partyId===selected);
  return <ScrollView contentContainerStyle={{padding:16,gap:10,backgroundColor:colors.surface}}>
    <Text accessibilityRole="header" style={[ink,{fontSize:24}]}>Tu red musical</Text>
    <Button title="Descubrir artistas" disabled={mode==='artist'} onPress={() => setMode('artist')}/>
    <Button title="Encontrar colaboradores" disabled={mode==='collaborator'} onPress={() => setMode('collaborator')}/>
    <Button title="Volver a mi nodo" onPress={() => move(undefined)}/>
    {graph.isPending && <Text style={ink}>Cargando red…</Text>}
    {graph.isError && <Button title="Red no disponible · Reintentar" onPress={() => void graph.refetch()}/>}
    {requests.length > 0 && <View>
      <Text accessibilityRole="header" style={[ink,{fontWeight:'bold'}]}>Solicitudes para seguirte</Text>
      {requests.map(request => <View key={request.partyId} style={{paddingVertical:8}}>
        <Text style={ink}>{request.displayName} quiere seguirte.</Text>
        <Button title={'Aprobar a '+request.displayName} disabled={answer.isPending} onPress={() => answer.mutate({request,operation:'approve'})}/>
        <Button title={'Rechazar a '+request.displayName} disabled={answer.isPending} onPress={() => answer.mutate({request,operation:'reject'})}/>
      </View>)}
    </View>}
    {data && <>
      <Button title="Editar mi perfil de descubrimiento" onPress={() => edit(data.preferences ?? emptyPreferences)}/>
      {draft && account.data && <View><Text style={ink}>Mostrar mi perfil en Descubrir</Text>
        <Switch accessibilityLabel="Mostrar mi perfil en Descubrir" value={account.data.discoverable}
          disabled={visibility.isPending} onValueChange={v => visibility.mutate(v)}/></View>}
      {draft && account.data && account.data.private !== undefined && account.data.privateAllowed !== false && <View>
        <Text style={ink}>Perfil privado</Text>
        <Switch accessibilityLabel="Perfil privado" value={account.data.private}
          disabled={privacy.isPending} onValueChange={v => privacy.mutate(v)}/>
        <Text style={ink}>Con el perfil privado apruebas a quien quiera seguirte. Quien no te sigue ve solo tu nombre y tu foto. Tus seguidores actuales se mantienen.</Text></View>}
      {draft && <View>{([['style','Estilos musicales (p. ej., dub, jazz)'],['offers','Roles que ofrezco (p. ej., batería, producción)'],['seeks','Roles que busco (p. ej., producción)']] as const).map(([k,label]) =>
        <View key={k}><Text style={ink}>{label}</Text><TextInput style={[ink,{borderBottomWidth:1,borderColor:colors.borderSubtle}]} accessibilityLabel={label}
          maxLength={64} value={draft[k]} onChangeText={v => edit({...draft,[k]:v})}/></View>)}
        <Text style={ink}>Usar mis favoritos y escuchas repetidas para descubrir artistas</Text>
        <Switch accessibilityLabel="Usar mi historial musical" value={draft.useListening} onValueChange={v => edit({...draft,useListening:v})}/>
        <Text style={ink}>Compartir conexiones con perfiles que también lo permiten</Text>
        <Switch accessibilityLabel="Compartir conexiones" value={draft.shareEdges} onValueChange={v => edit({...draft,shareEdges:v})}/>
        <Button title="Guardar" disabled={save.isPending} onPress={() => save.mutate(draft)}/>
        <Button title="Cancelar" onPress={() => edit(undefined)}/></View>}
      <Text accessibilityRole="header" style={ink}>Centro · {data.center}</Text>
      <Text style={ink}>La línea continua sale del centro hacia los perfiles que sigue. La discontinua indica sugerencias para ti. La cercanía refleja tu afinidad musical.</Text>
      <Svg height={288} width="100%" viewBox="0 0 288 288" style={{backgroundColor:'#101b2d'}}>
        {points.map(({n,x,y}) => <Line key={n.partyId} x1={144} y1={144} x2={x} y2={y} stroke={n.edge?'#83dfdb':'#bc9de7'} strokeDasharray={n.edge?undefined:'3 4'}/>)}
        <Circle cx={144} cy={144} r={7} fill="white"/>
        {points.map(({n,x,y,scale}) => <Circle key={n.partyId} cx={x} cy={y} r={7*scale} fill={n.edge?'#83dfdb':'#bc9de7'}
          stroke={selected===n.partyId?'white':'none'} onPress={() => select(n.partyId)}/>)}
      </Svg>
      <View style={{flexDirection:'row',justifyContent:'space-around'}}><Button title="Girar izquierda" onPress={() => rotate(yaw-.4)}/>
        <Button title="Girar derecha" onPress={() => rotate(yaw+.4)}/></View>
      {node && <View><Text accessibilityLiveRegion="polite" style={ink}>{node.displayName} · {reason(node)}</Text>
        <Button title="Centrar el mapa aquí" onPress={() => {move(node.partyId);select(undefined);}}/>
        <Button title={node.following ? 'Seguir perfil seleccionado' : followLabel(node,'perfil seleccionado')} disabled={node.following || Boolean(node.followRequested) || follow.isPending} onPress={() => follow.mutate(node)}/>
      </View>}
      {!data.items.length && <Text style={ink}>No hay perfiles visibles en este vecindario.</Text>}
      {data.items.map(n => <View key={n.partyId} style={{paddingVertical:8}}>
        <Text style={[ink,{fontWeight:'bold'}]}>{n.displayName}</Text>
        <Text style={ink}>{n.edge ? data.center+' sigue este perfil' : 'Sugerencia para ti'} · {reason(n)}</Text>
        <Button title={'Explorar '+n.displayName} onPress={() => {move(n.partyId);select(undefined);}}/>
        <Button title={followLabel(n,n.displayName)} disabled={n.following || Boolean(n.followRequested) || follow.isPending} onPress={() => follow.mutate(n)}/>
      </View>)}
    </>}
    {(save.isError || follow.isError || visibility.isError || privacy.isError || answer.isError) && <Text style={ink}>No se pudo guardar el cambio.</Text>}
  </ScrollView>;
}
