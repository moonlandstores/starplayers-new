import React from 'react';
import MatchWaiting from '../Shared/MatchWaiting';
export {startPublicMatch} from './Matchmaking.js';
export default function PlayOnline(props){return <MatchWaiting {...props} title="Finding Live Players…" description="Looking for players. Empty seats may be filled by computer opponents after 15 seconds."/>;}
